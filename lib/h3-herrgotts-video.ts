import { getSecondPassSourceSize, getFrameSize, type GenerationConfig, type H3RuntimeConfig, nearestFrameCount, safeTitle } from "@/lib/h3-workflow";

export const HERRGOTTS_CONTEXT_FRAMES = 22 as const;
export const LONG_VIDEO_MIN_SEGMENTS = 2;
export const LONG_VIDEO_MAX_SEGMENTS = 8;

type Node = { inputs: Record<string, unknown>; class_type: string; _meta?: Record<string, unknown> };
const link = (id: string, output = 0): [string, number] => [id, output];

export type HerrgottsSegment = {
  chainId: string;
  segmentIndex: number;
  segmentCount: number;
};

export function sanitizeChainId(value: string) {
  const clean = value.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  if (!clean) throw new Error("续接项目编号无效");
  return clean;
}

export function buildHerrgottsWorkflow(config: GenerationConfig & { motionContext: HerrgottsSegment }, runtime: H3RuntimeConfig) {
  const chainId = sanitizeChainId(config.motionContext.chainId);
  const index = Number(config.motionContext.segmentIndex);
  const count = Number(config.motionContext.segmentCount);
  if (!Number.isInteger(count) || count < LONG_VIDEO_MIN_SEGMENTS || count > LONG_VIDEO_MAX_SEGMENTS) throw new Error("续接段数必须在2～8段之间");
  if (!Number.isInteger(index) || index < 1 || index > count) throw new Error("续接段序号无效");
  const size = getFrameSize(config.resolution, config.aspectRatio || "16:9", config.customWidth, config.customHeight);
  const length = nearestFrameCount(config.seconds);
  const accelerationModel = config.accelerationModel || (config.turbo ? "turbo4" : "none");
  const referenceImages = config.referenceImages || [];
  if (referenceImages.length > 9) throw new Error("单段最多支持九张参考图");

  const prefix = `h3_continuous/prism-long/${chainId}/clip`;
  const workflow: Record<string, Node> = {
    "1": { inputs: { unet_name: runtime.diffusionModel, weight_dtype: "default" }, class_type: "UNETLoader" },
    "2": { inputs: { clip_name: runtime.textEncoder, type: "minimax", device: "default" }, class_type: "CLIPLoader" },
    "3": { inputs: { vae_name: runtime.videoVae }, class_type: "VAELoader" },
    "4": { inputs: { vae_name: runtime.audioVae }, class_type: "VAELoader" },
    "10": { inputs: { model: link("1"), conditioning: link("8") }, class_type: "BasicGuider" },
    "11": { inputs: { sampler_name: "res_multistep" }, class_type: "KSamplerSelect" },
    "12": { inputs: { model: link("1"), scheduler: "simple", steps: config.steps, denoise: 1 }, class_type: "BasicScheduler" },
    "13": { inputs: { noise_seed: config.seed }, class_type: "RandomNoise" },
    "14": { inputs: { noise: link("13"), guider: link("10"), sampler: link("11"), sigmas: link("12"), latent_image: link("8", 1) }, class_type: "SamplerCustomAdvanced" },
    "15": { inputs: { samples: link("14"), vae: link("3") }, class_type: "VAEDecode" },
    "16": { inputs: { samples: link("14"), vae: link("4") }, class_type: "VAEDecodeAudio" },
    "17": { inputs: { images: link("23"), audio: link("23", 1), fps: 24, bit_depth: 8 }, class_type: "CreateVideo" },
    "18": { inputs: { video: link("17"), filename_prefix: `video/long/${chainId}/S${String(index).padStart(2, "0")}_${safeTitle(config.title)}`, format: "auto", codec: "auto" }, class_type: "SaveVideo" },
    "22": { inputs: { images: link("15"), preset: "Balanced", analysis_window: 72, freeze_hold: 8, safety_margin: 3, context_frames: "22", analysis_size: 192, final_mean_diff_threshold: 0.012, final_active_pixel_threshold: 0.025, max_final_active_area_percent: 3, transition_mean_diff_threshold: 0.002, transition_active_pixel_threshold: 0.01, max_transition_active_area_percent: 1, min_static_transition_percent: 70, max_consecutive_motion_outliers: 2, final_reference_frames: 15, min_final_match_percent: 75, max_consecutive_final_outliers: 3, safety_mode: "fixed" }, class_type: "H3ContinuousAnalyzeHandoverV11" },
    "23": { inputs: { images: link("15"), handover: link("22"), audio: link("16"), output_mode: index === count ? "Final Clip" : "Full" }, class_type: "H3ContinuousStitchOutputV11" },
  };

  if (config.firstFrame) workflow["5"] = { inputs: { image: config.firstFrame }, class_type: "LoadImage", _meta: { title: "首帧参考（可选）" } };
  if (config.lastFrame) workflow["6"] = { inputs: { image: config.lastFrame }, class_type: "LoadImage", _meta: { title: `第${index}段尾帧参考（可选）` } };
  let referenceImageLink: [string, number] | undefined;
  referenceImages.forEach((image, referenceIndex) => {
    const loadId = String(40 + referenceIndex);
    workflow[loadId] = { inputs: { image }, class_type: "LoadImage", _meta: { title: `本段 @图片${referenceIndex + 1}` } };
    if (!referenceImageLink) {
      referenceImageLink = link(loadId);
      return;
    }
    const batchId = String(50 + referenceIndex);
    workflow[batchId] = { inputs: { image1: referenceImageLink, image2: link(loadId) }, class_type: "ImageBatch", _meta: { title: "组合本段明确调用的参考图" } };
    referenceImageLink = link(batchId);
  });
  const qwenReferenceLink = referenceImageLink || (config.firstFrame ? link("5") : undefined);

  let modelLink = link("1");
  if (accelerationModel === "turbo4") {
    if (!runtime.turboLora) throw new Error("当前后端未提供Turbo v4 LoRA");
    workflow["30"] = { inputs: { model: modelLink, lora_name: runtime.turboLora, strength: 1, low_vram: Boolean(config.turboLowVram) }, class_type: "MiniMaxH3TurboLoRA", _meta: { title: "MiniMax H3 Turbo LoRA" } };
    workflow["11"] = { inputs: {}, class_type: "MiniMaxH3TurboSampler", _meta: { title: "MiniMax H3 Turbo 采样器" } };
    modelLink = link("30");
  } else if (accelerationModel === "lightx2v-544p-v1" || accelerationModel === "lightx2v-768p-v1") {
    const is768p = accelerationModel === "lightx2v-768p-v1";
    const loraName = is768p ? runtime.lightx2v768Lora : runtime.lightx2v544Lora;
    if (!loraName) throw new Error(`当前后端未提供${is768p ? "LightX2V 768p" : "LightX2V 544p"} LoRA`);
    workflow["30"] = { inputs: { model: modelLink, lora_name: loraName, strength_model: 1 }, class_type: "LoraLoaderModelOnly", _meta: { title: is768p ? "LightX2V 4步 768p v1.0" : "LightX2V 8步 544p v1.0" } };
    workflow["31"] = { inputs: { model: link("30"), shift_video: is768p ? 6 : 12, shift_audio: 3 }, class_type: "MiniMaxH3SigmaShift", _meta: { title: is768p ? "LightX2V Sigma Shift 6/3" : "LightX2V Sigma Shift 12/3" } };
    workflow["11"] = { inputs: { sampler_name: "euler" }, class_type: "KSamplerSelect", _meta: { title: "LightX2V 官方 Euler 采样器" } };
    modelLink = link("31");
  } else {
    workflow["9"] = { inputs: { model: modelLink, shift_video: 12, shift_audio: 3 }, class_type: "MiniMaxH3SigmaShift" };
    modelLink = link("9");
  }

  if (runtime.sage && config.sage) {
    workflow["32"] = { inputs: { model: modelLink }, class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch", _meta: { title: "SageAttention" } };
    modelLink = link("32");
  }
  if (runtime.spectrum && config.spectrum && accelerationModel === "none") {
    workflow["33"] = { inputs: { enabled: true, blend_weight: 0.5, degree: 4, ridge_lambda: 0.1, window_size: 2, flex_window: 0.75, warmup_steps: 5, tail_actual_steps: 1, max_history: 8, debug: false, history_storage: "system_ram", model: modelLink }, class_type: "SpectrumApplyMiniMaxH3", _meta: { title: "Spectrum 保守策略" } };
    modelLink = link("33");
  }
  workflow["10"].inputs.model = modelLink;
  workflow["12"].inputs.model = modelLink;

  if (index === 1) {
    workflow["8"] = { inputs: { clip: link("2"), vae: link("3"), ...(config.firstFrame ? { first_frame: link("5") } : {}), ...(config.lastFrame ? { last_frame: link("6") } : {}), ...(qwenReferenceLink ? { reference_image: qwenReferenceLink } : {}), prompt: config.prompt, width: size.width, height: size.height, duration: config.seconds, ref_image_size: "match" }, class_type: "H3ContinuousStartV11", _meta: { title: "H3 首段 · 可选关键帧与 @参考图" } };
  } else {
    workflow["7"] = { inputs: { latent_path: `h3_continuous/prism-long/${chainId}`, clip_index: index - 1 }, class_type: "H3ContinuousLoadLatent" };
    workflow["8"] = { inputs: { clip: link("2"), vae: link("3"), previous_latent: link("7"), handover: link("7", 3), ...(config.lastFrame ? { last_frame: link("6") } : {}), ...(qwenReferenceLink ? { reference_image: qwenReferenceLink } : {}), prompt: config.prompt, width: size.width, height: size.height, duration: config.seconds, context_frames: "22", handover_mode: "auto", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 34, ref_image_size: "match" }, class_type: "H3ContinuousContinueV11" };
  }
  workflow["21"] = { inputs: { latent: link("14"), handover: link("22"), ...(index > 1 ? { head_context_frames: link("8", 2) } : {}), filename_prefix: prefix, clip_index: index }, class_type: "H3ContinuousSaveLatent" };
  if (config.secondPass) {
    if (!runtime.latentUpscaleModel) throw new Error("后端未识别H3 BF16潜变量放大模型");
    const sourceSize = getSecondPassSourceSize(config.resolution, config.aspectRatio || "16:9", size);
    // Both passes use the same temporal handover, each at its own spatial resolution.
    workflow["154"] = { ...workflow["8"], inputs: { ...workflow["8"].inputs }, _meta: { title: "长视频二采条件与高分辨率续接" } };
    Object.assign(workflow["8"].inputs, { width: sourceSize.width, height: sourceSize.height });
    if (index > 1) {
      workflow["170"] = { inputs: { latent_path: `h3_continuous/prism-long/${chainId}/first-pass`, clip_index: index - 1 }, class_type: "H3ContinuousLoadLatent", _meta: { title: "读取前段一采潜空间" } };
      workflow["8"].inputs.previous_latent = link("170");
      workflow["8"].inputs.handover = link("170", 3);
    }
    workflow["150"] = { inputs: { av_latent: link("14") }, class_type: "LTXVSeparateAVLatent" };
    workflow["151"] = { inputs: { model_name: runtime.latentUpscaleModel, mode: "target dimensions", "mode.width": size.width, "mode.height": size.height, align: 32, device: "cuda", precision: "bf16", latent: link("150") }, class_type: "MinimaxH3LatentUpscaler3D" };
    workflow["155"] = { inputs: { video_latent: link("151"), audio_latent: link("150", 1) }, class_type: "LTXVConcatAVLatent" };
    workflow["156"] = { inputs: { model: modelLink, conditioning: link("154") }, class_type: "BasicGuider" };
    workflow["157"] = { inputs: { sampler_name: "euler" }, class_type: "KSamplerSelect" };
    workflow["158"] = { inputs: { sigmas: "0.9035, 0.6316, 0.3158, 0.0000" }, class_type: "ManualSigmas" };
    workflow["159"] = { inputs: { noise: link("13"), guider: link("156"), sampler: link("157"), sigmas: link("158"), latent_image: link("155") }, class_type: "SamplerCustomAdvanced", _meta: { title: "长视频二采3步" } };
    workflow["15"].inputs.samples = link("159");
    workflow["16"].inputs.samples = link("159");
    workflow["171"] = { inputs: { ...workflow["21"].inputs, filename_prefix: `h3_continuous/prism-long/${chainId}/first-pass/clip` }, class_type: "H3ContinuousSaveLatent", _meta: { title: "保存一采续接潜空间" } };
    workflow["21"].inputs.latent = link("159");
    if (index > 1) workflow["21"].inputs.head_context_frames = link("154", 2);
  }
  return { workflow, length, deliveryFrames: length, deliverySeconds: length / 24, width: size.width, height: size.height };
}

export function buildHerrgottsAssemblyWorkflow(chainIdValue: string, title: string, segmentCount: number, runtime: Pick<H3RuntimeConfig, "videoVae" | "audioVae">) {
  const chainId = sanitizeChainId(chainIdValue);
  return {
    "1": { inputs: { vae_name: runtime.videoVae }, class_type: "VAELoader" },
    "2": { inputs: { vae_name: runtime.audioVae }, class_type: "VAELoader" },
    "3": { inputs: { video_vae: link("1"), audio_vae: link("2"), latent_prefix: `h3_continuous/prism-long/${chainId}/clip`, first_clip: 1, last_clip: segmentCount, filename_prefix: `video/long/${chainId}/FINAL_${safeTitle(title)}`, video_crossfade_frames: 4, audio_crossfade_ms: 15, luminance_match: false, luminance_fade_frames: 16, max_luminance_correction_percent: 10, crf: 18, max_safe_tail_bridge_frames: 2 }, class_type: "H3ContinuousStitchSavedChainV11" },
  } satisfies Record<string, Node>;
}

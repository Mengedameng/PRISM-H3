import { comfyFetch } from "@/lib/comfy";
import { chooseUpscaleModelForScale } from "@/lib/upscale-model";
import { faceReadiness } from "@/lib/face-refine/workflow";

type ObjectInfoNode = {
  input?: {
    required?: Record<string, unknown>;
    optional?: Record<string, unknown>;
  };
};

type ObjectInfo = Record<string, ObjectInfoNode>;

export type H3Capabilities = {
  coreAvailable: boolean;
  baseReady: boolean;
  referenceReady: boolean;
  ggufAvailable: boolean;
  ggufMode: boolean;
  sageAvailable: boolean;
  spectrumAvailable: boolean;
  turboReady: boolean;
  secondPassAvailable: boolean;
  longVideoSecondPassAvailable: boolean;
  autoFaceRefineAvailable: boolean;
  autoFaceRefineUnavailableReason: string;
  secondPassUnavailableReason: string;
  lightx2v544Ready: boolean;
  lightx2v768Ready: boolean;
  rtxSuperResolutionAvailable: boolean;
  rtxSuperResolutionUnavailableReason: string;
  videoSuperResolutionAvailable: boolean;
  videoSuperResolutionBackend: "rtx" | "model" | "";
  motionContextAvailable: boolean;
  digitalHumanMusicAvailable: boolean;
  digitalHumanQualityAvailable: boolean;
  missing: string[];
  models: {
    diffusion: string[];
    diffusionGguf: string[];
    textEncoders: string[];
    textEncodersGguf: string[];
    vaes: string[];
    loras: string[];
    upscale: string[];
  };
  selected: {
    baseModel: string;
    baseModelLoader: "native" | "gguf" | "";
    referenceModel: string;
    referenceModelLoader: "native" | "gguf" | "";
    textEncoder: string;
    textEncoderLoader: "native" | "gguf" | "";
    videoVae: string;
    audioVae: string;
    turboLora: string;
    lightx2v544Lora: string;
    lightx2v768Lora: string;
    upscaleModel: string;
    upscaleModel2x: string;
    upscaleModel4x: string;
    latentUpscaleModel: string;
  };
};

let cache: { expiresAt: number; value: H3Capabilities } | null = null;

function comboValues(node: ObjectInfoNode | undefined, key: string) {
  const raw = node?.input?.required?.[key];
  if (!Array.isArray(raw)) return [];
  if (Array.isArray(raw[0])) {
    return raw[0].filter((item): item is string => typeof item === "string");
  }
  const metadata = raw[1];
  if (metadata && typeof metadata === "object" && "options" in metadata && Array.isArray(metadata.options)) {
    return metadata.options.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function choose(
  values: string[],
  requiredTokens: string[],
  preferences: string[],
) {
  const eligible = values.filter((value) => {
    const lower = value.toLowerCase();
    return requiredTokens.every((token) => lower.includes(token));
  });
  return (
    eligible.sort((a, b) => {
      const left = preferences.findIndex((token) => a.toLowerCase().includes(token));
      const right = preferences.findIndex((token) => b.toLowerCase().includes(token));
      return (left < 0 ? preferences.length : left) -
        (right < 0 ? preferences.length : right);
    })[0] || ""
  );
}

function chooseFirst(
  values: string[],
  candidates: Array<{ required: string[]; preferences: string[] }>,
) {
  for (const candidate of candidates) {
    const match = choose(values, candidate.required, candidate.preferences);
    if (match) return match;
  }
  return "";
}

export async function getH3Capabilities(force = false): Promise<H3Capabilities> {
  if (!force && cache && cache.expiresAt > Date.now()) return cache.value;

  const response = await comfyFetch("/object_info");
  const info = (await response.json()) as ObjectInfo;
  const diffusionNative = comboValues(info.UNETLoader, "unet_name");
  const diffusionGguf = comboValues(info.UnetLoaderGGUF, "unet_name");
  const textEncodersNative = comboValues(info.CLIPLoader, "clip_name");
  const textEncodersGguf = comboValues(info.CLIPLoaderGGUF, "clip_name");
  const diffusion = [...new Set([...diffusionNative, ...diffusionGguf])];
  const textEncoders = [...new Set([...textEncodersNative, ...textEncodersGguf])];
  const vaes = comboValues(info.VAELoader, "vae_name");
  const turboLoras = comboValues(info.MiniMaxH3TurboLoRA, "lora_name");
  const standardLoras = comboValues(info.LoraLoaderModelOnly, "lora_name");
  const upscaleModels = comboValues(info.UpscaleModelLoader, "model_name");
  const latentUpscaleModels = comboValues(info.MinimaxH3LatentUpscaler3D, "model_name");
  const loras = [...new Set([...turboLoras, ...standardLoras])];

  const nativeBaseModel = choose(diffusionNative, ["minimax", "h3", "fl2va"], [
    "pruned_int8_convrot",
    "pruned_fp8_scaled",
    "int8_convrot",
    "pruned_bf16",
    "bf16",
  ]);
  const ggufBaseModel = choose(diffusionGguf, ["minimax", "h3", "fl2va"], [
    "q3_k_m",
    "q4_k_m",
    "q3",
    "q4",
  ]);
  const nativeReferenceModel = choose(diffusionNative, ["minimax", "h3", "ref2va"], [
    "pruned_int8_convrot",
    "pruned_fp8_scaled",
    "int8_convrot",
    "pruned_bf16",
    "bf16",
  ]);
  const ggufReferenceModel = choose(diffusionGguf, ["minimax", "h3", "ref2va"], [
    "q3_k_m",
    "q4_k_m",
    "q3",
    "q4",
  ]);
  const nativeTextEncoder = chooseFirst(textEncodersNative, [
    {
      required: ["minimax", "h3"],
      preferences: ["nvfp4_awq", "int4_convrot", "int8_convrot", "bf16"],
    },
    {
      required: ["qwen3", "vl", "32b"],
      preferences: ["nvfp4_awq", "int4_convrot", "int8_convrot", "bf16"],
    },
  ]);
  const ggufTextEncoder = chooseFirst(textEncodersGguf, [
    {
      required: ["minimax", "h3"],
      preferences: ["q4_k_m", "q3_k_m", "q4", "q3"],
    },
    {
      required: ["qwen3", "vl", "32b"],
      preferences: ["q4_k_m", "q3_k_m", "q4", "q3"],
    },
  ]);

  const selected = {
    baseModel: nativeBaseModel || ggufBaseModel,
    baseModelLoader: nativeBaseModel ? "native" as const : ggufBaseModel ? "gguf" as const : "" as const,
    referenceModel: nativeReferenceModel || ggufReferenceModel,
    referenceModelLoader: nativeReferenceModel ? "native" as const : ggufReferenceModel ? "gguf" as const : "" as const,
    textEncoder: nativeTextEncoder || ggufTextEncoder,
    textEncoderLoader: nativeTextEncoder ? "native" as const : ggufTextEncoder ? "gguf" as const : "" as const,
    videoVae: choose(vaes, ["minimax", "h3", "video", "vae"], ["fp16", "int8"]),
    audioVae: choose(vaes, ["minimax", "h3", "audio", "vae"], ["fp32", "fp16"]),
    turboLora: choose(turboLoras, ["minimax", "h3", "turbo"], [
      "v4_step600_ema",
      "v4_step600",
      "ema_ckpt850",
      "ckpt850",
      "ema",
    ]),
    lightx2v544Lora: choose(standardLoras, ["minimax", "h3", "turbo", "8step", "v1.0"], ["comfyui_bf16"]),
    lightx2v768Lora: choose(standardLoras, ["minimax", "h3", "turbo", "4step", "v1.0", "768p"], ["comfyui_bf16"]),
    upscaleModel: chooseFirst(upscaleModels, [
      { required: ["ultrasharp"], preferences: ["4x"] },
      { required: ["esrgan"], preferences: ["4x"] },
    ]) || upscaleModels[0] || "",
    upscaleModel2x: chooseUpscaleModelForScale(upscaleModels, 2),
    upscaleModel4x: chooseUpscaleModelForScale(upscaleModels, 4),
    latentUpscaleModel: choose(latentUpscaleModels, ["minimax", "h3", "latent", "upscaler", "3d"], ["bf16", "fp16"]),
  };

  const coreAvailable = Boolean(
    info.MiniMaxH3ImageToVideo &&
      (info.UNETLoader || info.UnetLoaderGGUF) &&
      (info.CLIPLoader || info.CLIPLoaderGGUF) &&
      info.VAELoader &&
      info.CreateVideo &&
      info.SaveVideo,
  );
  const baseReady = Boolean(
    coreAvailable &&
      selected.baseModel &&
      selected.textEncoder &&
      selected.videoVae &&
      selected.audioVae,
  );
  const referenceReady = Boolean(
    baseReady &&
      info.MiniMaxH3ReferenceToVideo &&
      info.LoadVideo &&
      info.VideoFrameSample &&
      info.GetVideoComponents &&
      info.LoadAudio &&
      selected.referenceModel,
  );
  const ggufAvailable = Boolean(info.UnetLoaderGGUF && info.CLIPLoaderGGUF);
  const ggufMode = selected.baseModelLoader === "gguf" || selected.textEncoderLoader === "gguf";
  const sageAvailable = Boolean(info.MiniMaxH3MemoryEfficientSageAttentionPatch);
  const spectrumAvailable = Boolean(info.SpectrumApplyMiniMaxH3);
  const turboReady = Boolean(!ggufMode &&
    info.MiniMaxH3TurboLoRA && info.MiniMaxH3TurboSampler && selected.turboLora,
  );
  const secondPassAvailable = Boolean(
    !ggufMode && info.MinimaxH3LatentUpscaler3D && info.LTXVSeparateAVLatent &&
      info.LTXVConcatAVLatent && info.ManualSigmas && selected.latentUpscaleModel,
  );
  const secondPassUnavailableReason = secondPassAvailable
    ? ""
    : "后端缺少H3 BF16潜变量放大节点、模型或AV潜空间节点";
  const lightx2vNodesReady = Boolean(!ggufMode && info.LoraLoaderModelOnly && info.MiniMaxH3SigmaShift);
  const lightx2v544Ready = Boolean(lightx2vNodesReady && selected.lightx2v544Lora);
  const lightx2v768Ready = Boolean(lightx2vNodesReady && selected.lightx2v768Lora);
  const rtxVfxDisabled = process.env.PRISM_H3_DISABLE_RTX_VFX === "1";
  const rtxSuperResolutionAvailable = Boolean(!rtxVfxDisabled && info.RTXVideoSuperResolution);
  const rtxSuperResolutionUnavailableReason = rtxVfxDisabled
    ? "当前 Linux 云端不支持 NVIDIA RTX Video SDK"
    : info.RTXVideoSuperResolution
      ? ""
      : "后端未安装 NVIDIA RTX 节点或专有运行时";
  const modelSuperResolutionAvailable = Boolean(
    info.UpscaleModelLoader && info.ImageUpscaleWithModel && info.ImageScaleBy && selected.upscaleModel,
  );
  const videoSuperResolutionBackend = rtxSuperResolutionAvailable
    ? "rtx" as const
    : modelSuperResolutionAvailable
      ? "model" as const
      : "" as const;
  const videoSuperResolutionAvailable = Boolean(videoSuperResolutionBackend);
  const motionContextAvailable = Boolean(
    info.H3ContinuousStartV11 &&
      info.H3ContinuousContinueV11 &&
      info.H3ContinuousAnalyzeHandoverV11 &&
      info.H3ContinuousSaveLatent &&
      info.H3ContinuousLoadLatent &&
      info.H3ContinuousStitchOutputV11 &&
      info.H3ContinuousStitchSavedChainV11,
  );
  const digitalHumanMusicAvailable = Boolean(
    referenceReady &&
      motionContextAvailable &&
      info.LoadAudio &&
      info.H3ContinuousDigitalHumanStartV14 &&
      info.H3ContinuousAudioContinueV12,
  );
  const digitalHumanQualityAvailable = Boolean(digitalHumanMusicAvailable && info.H3ContinuousAudioStartI2VV13 && turboReady);

  const missing: string[] = [];
  if (!coreAvailable) missing.push("ComfyUI H3 核心节点");
  if (!selected.baseModel) missing.push("H3 FL2VA 模型");
  if (!selected.textEncoder) missing.push("H3 文本编码器");
  if (!selected.videoVae) missing.push("H3 视频 VAE");
  if (!selected.audioVae) missing.push("H3 音频 VAE");
  if (selected.referenceModel && (!info.LoadVideo || !info.VideoFrameSample || !info.GetVideoComponents || !info.LoadAudio)) {
    missing.push("全能参考媒体节点");
  }

  const value: H3Capabilities = {
    autoFaceRefineAvailable: faceReadiness(info, true).available,
    autoFaceRefineUnavailableReason: faceReadiness(info, true).missing.join("、"),
    coreAvailable,
    baseReady,
    referenceReady,
    ggufAvailable,
    ggufMode,
    sageAvailable,
    spectrumAvailable,
    turboReady,
    secondPassAvailable,
    longVideoSecondPassAvailable: Boolean(baseReady && motionContextAvailable && secondPassAvailable),
    secondPassUnavailableReason,
    lightx2v544Ready,
    lightx2v768Ready,
    rtxSuperResolutionAvailable,
    rtxSuperResolutionUnavailableReason,
    videoSuperResolutionAvailable,
    videoSuperResolutionBackend,
    motionContextAvailable,
    digitalHumanMusicAvailable,
    digitalHumanQualityAvailable,
    missing,
    models: { diffusion, diffusionGguf, textEncoders, textEncodersGguf, vaes, loras, upscale: upscaleModels },
    selected,
  };
  cache = { expiresAt: Date.now() + 20000, value };
  return value;
}

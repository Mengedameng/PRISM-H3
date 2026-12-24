import { inferUpscaleModelScale, upscaleModelLabel } from "@/lib/upscale-model";

export type GenerationMode = "text" | "first" | "first-last" | "reference";
export type ResolutionKey = "480p" | "720p" | "1080p" | "custom";
export type AspectRatioKey = "16:9" | "9:16" | "1:1" | "4:3" | "3:4";
export type FrameFit = "cover" | "stretch";
export type ModelLoaderKind = "native" | "gguf";
export type AccelerationModel = "none" | "turbo4" | "lightx2v-544p-v1" | "lightx2v-768p-v1";

export type CustomLoraSelection = {
  id: string;
  loraName: string;
  displayName: string;
  category: "style" | "character";
  targetBranch: "fl2va" | "ref2va" | "h3";
  strength: number;
  triggerWords?: string;
  sha256?: string;
};

export type GenerationConfig = {
  mode: GenerationMode;
  prompt: string;
  resolution: ResolutionKey;
  customWidth?: number;
  customHeight?: number;
  aspectRatio?: AspectRatioKey;
  frameFit?: FrameFit;
  seconds: number;
  steps: number;
  seed: number;
  sage?: boolean;
  spectrum: boolean;
  turbo?: boolean;
  accelerationModel?: AccelerationModel;
  /** @deprecated Kept for history/API compatibility with pre-multi-LoRA drafts. */
  customLora?: CustomLoraSelection;
  customLoras?: CustomLoraSelection[];
  turboLowVram?: boolean;
  secondPass?: boolean;
  autoFaceRefine?: boolean;
  rtxUpscale?: boolean;
  rtxUpscaleScale?: number;
  rtxUpscaleQuality?: "LOW" | "MEDIUM" | "HIGH" | "ULTRA";
  title: string;
  cropDelivery: boolean;
  firstFrame?: string;
  lastFrame?: string;
  referenceImages?: string[];
  referenceVideos?: Array<{ file: string; frames: number; useAudio: boolean }>;
  referenceAudios?: string[];
  /** Internal exact legal frame count used by chained workflows. */
  sampleFrames?: number;
};

export type H3RuntimeConfig = {
  diffusionModel: string;
  diffusionLoader: ModelLoaderKind;
  textEncoder: string;
  textEncoderLoader: ModelLoaderKind;
  videoVae: string;
  audioVae: string;
  turboLora?: string;
  lightx2v544Lora?: string;
  lightx2v768Lora?: string;
  sage: boolean;
  spectrum: boolean;
  rtxSuperResolution: boolean;
  videoSuperResolutionBackend?: "rtx" | "model" | "";
  upscaleModel?: string;
  latentUpscaleModel?: string;
};

export const ASPECT_RATIOS: Record<AspectRatioKey, { label: string; hint: string }> = {
  "16:9": { label: "16:9", hint: "横屏" },
  "9:16": { label: "9:16", hint: "竖屏" },
  "1:1": { label: "1:1", hint: "方形" },
  "4:3": { label: "4:3", hint: "横屏" },
  "3:4": { label: "3:4", hint: "竖屏" },
};

export const RESOLUTIONS: Record<Exclude<ResolutionKey, "custom">, { label: string }> = {
  "480p": { label: "480P" },
  "720p": { label: "720P" },
  "1080p": { label: "1080P" },
} as const;

const FRAME_SIZES: Record<AspectRatioKey, Record<Exclude<ResolutionKey, "custom">, {
  width: number;
  height: number;
  deliveryWidth: number;
  deliveryHeight: number;
}>> = {
  "16:9": {
    "480p": { width: 864, height: 480, deliveryWidth: 864, deliveryHeight: 480 },
    "720p": { width: 1280, height: 736, deliveryWidth: 1280, deliveryHeight: 720 },
    "1080p": { width: 1920, height: 1088, deliveryWidth: 1920, deliveryHeight: 1080 },
  },
  "9:16": {
    "480p": { width: 480, height: 864, deliveryWidth: 480, deliveryHeight: 864 },
    "720p": { width: 736, height: 1280, deliveryWidth: 720, deliveryHeight: 1280 },
    "1080p": { width: 1088, height: 1920, deliveryWidth: 1080, deliveryHeight: 1920 },
  },
  "1:1": {
    "480p": { width: 640, height: 640, deliveryWidth: 640, deliveryHeight: 640 },
    "720p": { width: 960, height: 960, deliveryWidth: 960, deliveryHeight: 960 },
    "1080p": { width: 1440, height: 1440, deliveryWidth: 1440, deliveryHeight: 1440 },
  },
  "4:3": {
    "480p": { width: 768, height: 576, deliveryWidth: 768, deliveryHeight: 576 },
    "720p": { width: 1152, height: 864, deliveryWidth: 1152, deliveryHeight: 864 },
    "1080p": { width: 1664, height: 1248, deliveryWidth: 1664, deliveryHeight: 1248 },
  },
  "3:4": {
    "480p": { width: 576, height: 768, deliveryWidth: 576, deliveryHeight: 768 },
    "720p": { width: 864, height: 1152, deliveryWidth: 864, deliveryHeight: 1152 },
    "1080p": { width: 1248, height: 1664, deliveryWidth: 1248, deliveryHeight: 1664 },
  },
};

export const CUSTOM_FRAME_LIMITS = {
  minEdge: 256,
  maxEdge: 2560,
  maxPixels: 2560 * 1440,
  step: 32,
} as const;

export function validateCustomFrameSize(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return "自定义宽高必须是整数";
  if (width % CUSTOM_FRAME_LIMITS.step !== 0 || height % CUSTOM_FRAME_LIMITS.step !== 0) return "自定义宽高必须是32的倍数";
  if (width < CUSTOM_FRAME_LIMITS.minEdge || height < CUSTOM_FRAME_LIMITS.minEdge) return `自定义宽高不能小于${CUSTOM_FRAME_LIMITS.minEdge}`;
  if (width > CUSTOM_FRAME_LIMITS.maxEdge || height > CUSTOM_FRAME_LIMITS.maxEdge) return `自定义宽高不能超过${CUSTOM_FRAME_LIMITS.maxEdge}`;
  if (width * height > CUSTOM_FRAME_LIMITS.maxPixels) return `自定义分辨率不能超过${CUSTOM_FRAME_LIMITS.maxPixels.toLocaleString("zh-CN")}像素`;
  return "";
}

export function getFrameSize(
  resolution: ResolutionKey,
  aspectRatio: AspectRatioKey = "16:9",
  customWidth = 2560,
  customHeight = 1440,
) {
  if (resolution === "custom") {
    const error = validateCustomFrameSize(customWidth, customHeight);
    if (error) throw new Error(error);
    return { width: customWidth, height: customHeight, deliveryWidth: customWidth, deliveryHeight: customHeight };
  }
  return FRAME_SIZES[aspectRatio][resolution];
}

export function nearestFrameCount(seconds: number) {
  const k = Math.max(0, Math.round((seconds * 24 - 5) / 17));
  return 17 * k + 5;
}

export function safeTitle(value: string) {
  const cleaned = value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 48);
  return cleaned || "UNTITLED";
}

function link(node: string, output = 0): [string, number] {
  return [node, output];
}

export function getSecondPassSourceSize(
  resolution: ResolutionKey,
  aspectRatio: AspectRatioKey,
  target: { width: number; height: number },
) {
  if (resolution === "1080p") return getFrameSize("720p", aspectRatio);
  if (resolution === "720p") return getFrameSize("480p", aspectRatio);
  const reduced = (value: number) => Math.max(32, Math.floor((value * 2) / 3 / 32) * 32);
  return {
    width: reduced(target.width),
    height: reduced(target.height),
    deliveryWidth: reduced(target.width),
    deliveryHeight: reduced(target.height),
  };
}

export function buildImageWorkflow(config: GenerationConfig, runtime: H3RuntimeConfig) {
  const isReference = config.mode === "reference";
  const referenceImages = config.referenceImages || [];
  const referenceVideos = config.referenceVideos || [];
  const referenceAudios = config.referenceAudios || [];
  if (isReference && referenceImages.length + referenceVideos.length + referenceAudios.length === 0) {
    throw new Error("全能参考模式至少需要一个图片、视频或音频素材");
  }
  if (referenceImages.length > 9) {
    throw new Error("全能参考模式最多支持九张参考图片");
  }
  if (referenceVideos.length > 3) throw new Error("全能参考模式最多支持三个参考视频");
  if (referenceAudios.length > 3) throw new Error("全能参考模式最多支持三个独立参考音频");

  const aspectRatio = config.aspectRatio || "16:9";
  const size = getFrameSize(config.resolution, aspectRatio, config.customWidth, config.customHeight);
  const secondPass = Boolean(config.secondPass);
  if (secondPass && !runtime.latentUpscaleModel) throw new Error("后端未识别H3 BF16潜变量放大模型");
  const firstPassSize = secondPass
    ? getSecondPassSourceSize(config.resolution, aspectRatio, size)
    : size;
  const length = config.sampleFrames ?? nearestFrameCount(config.seconds);
  if (!Number.isInteger(length) || length < 5 || (length - 5) % 17 !== 0) {
    throw new Error("H3采样帧数必须符合17*k+5");
  }
  const imageInputs: Record<string, unknown> = {
    prompt: config.prompt,
    width: firstPassSize.width,
    height: firstPassSize.height,
    length,
    clip: link("8"),
    vae: link("9"),
  };

  if (isReference) {
    imageInputs.audio_vae = link("10");
    imageInputs.ref_image_size = "match";
  }

  const workflow: Record<string, unknown> = {
    "2": {
      inputs: imageInputs,
      class_type: isReference
        ? "MiniMaxH3ReferenceToVideo"
        : "MiniMaxH3ImageToVideo",
      _meta: { title: isReference ? "H3 全能参考生成参数" : "H3 生成参数" },
    },
    "3": {
      inputs: { noise_seed: config.seed },
      class_type: "RandomNoise",
      _meta: { title: "Seed" },
    },
    "4": {
      inputs: {
        scheduler: isReference ? "beta" : "simple",
        steps: config.steps,
        denoise: 1,
        model: link("5"),
      },
      class_type: "BasicScheduler",
      _meta: { title: "采样步数" },
    },
    "5": runtime.diffusionLoader === "gguf"
      ? {
          inputs: { unet_name: runtime.diffusionModel },
          class_type: "UnetLoaderGGUF",
          _meta: { title: "GGUF MiniMax H3" },
        }
      : {
          inputs: {
            unet_name: runtime.diffusionModel,
            weight_dtype: "default",
          },
          class_type: "UNETLoader",
          _meta: { title: "原生量化 MiniMax H3" },
        },
    "8": runtime.textEncoderLoader === "gguf"
      ? {
          inputs: {
            clip_name: runtime.textEncoder,
            type: "wan",
          },
          class_type: "CLIPLoaderGGUF",
          _meta: { title: "GGUF H3 文本编码器" },
        }
      : {
          inputs: {
            clip_name: runtime.textEncoder,
            type: "minimax",
            device: "default",
          },
          class_type: "CLIPLoader",
          _meta: { title: "H3 文本编码器" },
        },
    "9": {
      inputs: { vae_name: runtime.videoVae },
      class_type: "VAELoader",
      _meta: { title: "视频 VAE" },
    },
    "10": {
      inputs: { vae_name: runtime.audioVae },
      class_type: "VAELoader",
      _meta: { title: "音频 VAE" },
    },
    "11": {
      inputs: { model: link("5"), conditioning: link("2") },
      class_type: "BasicGuider",
    },
    "12": {
      inputs: { sampler_name: "res_multistep" },
      class_type: "KSamplerSelect",
    },
    "13": {
      inputs: {
        noise: link("3"),
        guider: link("11"),
        sampler: link("12"),
        sigmas: link("4"),
        latent_image: link("2", 1),
      },
      class_type: "SamplerCustomAdvanced",
    },
    "14": {
      inputs: { samples: link("13"), vae: link("9") },
      class_type: "VAEDecode",
    },
    "15": {
      inputs: { samples: link("13"), vae: link("10") },
      class_type: "VAEDecodeAudio",
    },
    "16": {
      inputs: {
        fps: 24,
        bit_depth: 8,
        images: link("14"),
        audio: link("15"),
      },
      class_type: "CreateVideo",
      _meta: { title: "合成 24fps 视频" },
    },
    "17": {
      inputs: {
        filename_prefix: `video/H3_UI_${safeTitle(config.title)}_${config.steps}STEP_${config.seconds}S`,
        format: "auto",
        codec: "auto",
        video: link("16"),
      },
      class_type: "SaveVideo",
      _meta: { title: "保存视频" },
    },
  };

  let modelLink = link("5");
  const accelerationModel = config.accelerationModel || (config.turbo ? "turbo4" : "none");
  const customLoras = config.customLoras || (config.customLora ? [config.customLora] : []);
  customLoras.forEach((customLora, index) => {
    const nodeId = String(300 + index);
    workflow[nodeId] = {
      inputs: {
        model: modelLink,
        lora_name: customLora.loraName,
        strength_model: customLora.strength,
      },
      class_type: "LoraLoaderModelOnly",
      _meta: { title: `PRISM 用户 LoRA · ${customLora.displayName}` },
    };
    modelLink = link(nodeId);
  });
  if (accelerationModel === "turbo4" && runtime.turboLora) {
    workflow["31"] = {
      inputs: {
        model: modelLink,
        lora_name: runtime.turboLora,
        strength: 1,
        low_vram: Boolean(config.turboLowVram),
      },
      class_type: "MiniMaxH3TurboLoRA",
      _meta: { title: "MiniMax H3 Turbo LoRA" },
    };
    workflow["12"] = {
      inputs: {},
      class_type: "MiniMaxH3TurboSampler",
      _meta: { title: "MiniMax H3 Turbo 采样器" },
    };
    modelLink = link("31");
  } else if (
    (accelerationModel === "lightx2v-544p-v1" && runtime.lightx2v544Lora) ||
    (accelerationModel === "lightx2v-768p-v1" && runtime.lightx2v768Lora)
  ) {
    const is768p = accelerationModel === "lightx2v-768p-v1";
    workflow["31"] = {
      inputs: {
        model: modelLink,
        lora_name: is768p ? runtime.lightx2v768Lora : runtime.lightx2v544Lora,
        strength_model: 1,
      },
      class_type: "LoraLoaderModelOnly",
      _meta: { title: is768p ? "LightX2V 4步 768p v1.0" : "LightX2V 8步 544p v1.0" },
    };
    workflow["32"] = {
      inputs: {
        model: link("31"),
        shift_video: is768p ? 6 : 12,
        shift_audio: 3,
      },
      class_type: "MiniMaxH3SigmaShift",
      _meta: { title: is768p ? "LightX2V Sigma Shift 6/3" : "LightX2V Sigma Shift 12/3" },
    };
    workflow["12"] = {
      inputs: { sampler_name: "euler" },
      class_type: "KSamplerSelect",
      _meta: { title: "LightX2V 官方 Euler 采样器" },
    };
    modelLink = link("32");
  }

  if (runtime.sage && config.sage) {
    workflow["6"] = {
      inputs: { model: modelLink },
      class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch",
      _meta: { title: "SageAttention" },
    };
    modelLink = link("6");
  }

  if (runtime.spectrum && config.spectrum && accelerationModel === "none") {
    workflow["7"] = {
      inputs: {
        enabled: true,
        blend_weight: 0.5,
        degree: 4,
        ridge_lambda: 0.1,
        window_size: 2,
        flex_window: 0.75,
        warmup_steps: 5,
        tail_actual_steps: 1,
        max_history: 8,
        debug: false,
        history_storage: "system_ram",
        model: modelLink,
      },
      class_type: "SpectrumApplyMiniMaxH3",
      _meta: { title: "Spectrum 保守策略" },
    };
    modelLink = link("7");
  }

  (workflow["4"] as { inputs: Record<string, unknown> }).inputs.model = modelLink;
  (workflow["11"] as { inputs: Record<string, unknown> }).inputs.model = modelLink;

  if (config.mode === "first" || config.mode === "first-last") {
    if (!config.firstFrame) throw new Error("首帧模式需要上传首帧");
    workflow["18"] = {
      inputs: { image: config.firstFrame },
      class_type: "LoadImage",
      _meta: { title: "首帧" },
    };
    workflow["20"] = {
      inputs: {
        image: link("18"),
        upscale_method: "lanczos",
        width: firstPassSize.width,
        height: firstPassSize.height,
        crop: config.frameFit === "stretch" ? "disabled" : "center",
      },
      class_type: "ImageScale",
      _meta: { title: config.frameFit === "stretch" ? "首帧拉伸适配" : "首帧居中裁切" },
    };
    imageInputs.first_frame = link("20");
  }

  if (config.mode === "first-last") {
    if (!config.lastFrame) throw new Error("首尾帧模式需要上传尾帧");
    workflow["19"] = {
      inputs: { image: config.lastFrame },
      class_type: "LoadImage",
      _meta: { title: "尾帧" },
    };
    workflow["21"] = {
      inputs: {
        image: link("19"),
        upscale_method: "lanczos",
        width: firstPassSize.width,
        height: firstPassSize.height,
        crop: config.frameFit === "stretch" ? "disabled" : "center",
      },
      class_type: "ImageScale",
      _meta: { title: config.frameFit === "stretch" ? "尾帧拉伸适配" : "尾帧居中裁切" },
    };
    imageInputs.last_frame = link("21");
  }

  if (isReference) {
    referenceImages.forEach((image, index) => {
      const nodeId = String(18 + index);
      workflow[nodeId] = {
        inputs: { image },
        class_type: "LoadImage",
        _meta: { title: `参考图片 ${index + 1}` },
      };
      imageInputs[`ref_images.ref_image_${index}`] = link(nodeId);
    });
    referenceVideos.forEach((video, index) => {
      const loadNodeId = String(40 + index * 4);
      const sampleNodeId = String(41 + index * 4);
      const componentsNodeId = String(42 + index * 4);
      const sourceComponentsNodeId = String(43 + index * 4);
      workflow[loadNodeId] = {
        inputs: { file: video.file },
        class_type: "LoadVideo",
        _meta: { title: `参考视频 ${index + 1}` },
      };
      workflow[sampleNodeId] = {
        inputs: {
          video: link(loadNodeId),
          num_frames: Math.max(5, Math.min(360, Math.round(video.frames))),
          strategy: "uniform",
          seed: 0,
        },
        class_type: "VideoFrameSample",
        _meta: { title: `参考视频 ${index + 1} · 统一24fps` },
      };
      workflow[componentsNodeId] = {
        inputs: { video: link(sampleNodeId) },
        class_type: "GetVideoComponents",
        _meta: { title: `参考视频 ${index + 1} · 提取24fps画面` },
      };
      workflow[sourceComponentsNodeId] = {
        inputs: { video: link(loadNodeId) },
        class_type: "GetVideoComponents",
        _meta: { title: `参考视频 ${index + 1} · 提取原声` },
      };
      imageInputs[`ref_videos.ref_video_${index}`] = link(componentsNodeId, 0);
      if (video.useAudio) imageInputs[`ref_video_audios.ref_video_audio_${index}`] = link(sourceComponentsNodeId, 1);
    });
    referenceAudios.forEach((audio, index) => {
      const nodeId = String(60 + index);
      workflow[nodeId] = {
        inputs: { audio },
        class_type: "LoadAudio",
        _meta: { title: `独立参考音频 ${index + 1}` },
      };
      imageInputs[`ref_audios.ref_audio_${index}`] = link(nodeId);
    });
  }

  let outputImages = link("14");

  if (secondPass) {
    workflow["150"] = { inputs: { av_latent: link("13") }, class_type: "LTXVSeparateAVLatent", _meta: { title: "分离一采AV潜空间" } };
    workflow["151"] = {
      inputs: {
        model_name: runtime.latentUpscaleModel,
        mode: "target dimensions",
        "mode.width": size.width,
        "mode.height": size.height,
        align: 32,
        device: "cuda",
        precision: "bf16",
        latent: link("150"),
      },
      class_type: "MinimaxH3LatentUpscaler3D",
      _meta: { title: "BF16 H3潜变量放大" },
    };
    const secondPassInputs: Record<string, unknown> = { ...imageInputs, width: size.width, height: size.height };
    if (config.mode === "first" || config.mode === "first-last") {
      workflow["152"] = {
        inputs: { image: link("18"), upscale_method: "lanczos", width: size.width, height: size.height, crop: config.frameFit === "stretch" ? "disabled" : "center" },
        class_type: "ImageScale",
        _meta: { title: "二采首帧适配" },
      };
      secondPassInputs.first_frame = link("152");
    }
    if (config.mode === "first-last") {
      workflow["153"] = {
        inputs: { image: link("19"), upscale_method: "lanczos", width: size.width, height: size.height, crop: config.frameFit === "stretch" ? "disabled" : "center" },
        class_type: "ImageScale",
        _meta: { title: "二采尾帧适配" },
      };
      secondPassInputs.last_frame = link("153");
    }
    workflow["154"] = {
      inputs: secondPassInputs,
      class_type: isReference ? "MiniMaxH3ReferenceToVideo" : "MiniMaxH3ImageToVideo",
      _meta: { title: "二采条件重建" },
    };
    workflow["155"] = { inputs: { video_latent: link("151"), audio_latent: link("150", 1) }, class_type: "LTXVConcatAVLatent", _meta: { title: "合并二采AV潜空间" } };
    workflow["156"] = { inputs: { model: modelLink, conditioning: link("154") }, class_type: "BasicGuider", _meta: { title: "二采引导" } };
    workflow["157"] = { inputs: { sampler_name: "euler" }, class_type: "KSamplerSelect", _meta: { title: "二采Euler" } };
    workflow["158"] = { inputs: { sigmas: "0.9035, 0.6316, 0.3158, 0.0000" }, class_type: "ManualSigmas", _meta: { title: "二采3步Sigma" } };
    workflow["159"] = { inputs: { noise: link("3"), guider: link("156"), sampler: link("157"), sigmas: link("158"), latent_image: link("155") }, class_type: "SamplerCustomAdvanced", _meta: { title: "二采3步" } };
    workflow["160"] = { inputs: { samples: link("159"), vae: link("9") }, class_type: "VAEDecode", _meta: { title: "二采视频解码" } };
    workflow["161"] = { inputs: { samples: link("159"), vae: link("10") }, class_type: "VAEDecodeAudio", _meta: { title: "二采音频解码" } };
    workflow["162"] = { inputs: { fps: 24, bit_depth: 8, images: link("14"), audio: link("15") }, class_type: "CreateVideo", _meta: { title: "合成一采原片" } };
    workflow["163"] = { inputs: { filename_prefix: `video/H3_UI_${safeTitle(config.title)}_一采_${firstPassSize.width}x${firstPassSize.height}`, format: "auto", codec: "auto", video: link("162") }, class_type: "SaveVideo", _meta: { title: "保存一采原片" } };
    outputImages = link("160");
    (workflow["16"] as { inputs: Record<string, unknown> }).inputs.audio = link("161");
    (workflow["17"] as { inputs: Record<string, unknown> }).inputs.filename_prefix = `video/H3_UI_${safeTitle(config.title)}_二采_${size.width}x${size.height}`;
    (workflow["17"] as { _meta: Record<string, unknown> })._meta.title = "保存二采增强版";
  }

  if (config.cropDelivery && (size.deliveryWidth !== size.width || size.deliveryHeight !== size.height)) {
    workflow["30"] = {
      inputs: {
        image: outputImages,
        width: size.deliveryWidth,
        height: size.deliveryHeight,
        x: Math.floor((size.width - size.deliveryWidth) / 2),
        y: Math.floor((size.height - size.deliveryHeight) / 2),
      },
      class_type: "ImageCrop",
      _meta: { title: "交付尺寸居中裁切" },
    };
    outputImages = link("30");
  }

  if (config.rtxUpscale && runtime.videoSuperResolutionBackend === "model" && runtime.upscaleModel) {
    const nativeUpscaleScale = inferUpscaleModelScale(runtime.upscaleModel);
    workflow["33"] = {
      inputs: { model_name: runtime.upscaleModel },
      class_type: "UpscaleModelLoader",
      _meta: { title: `加载 AI 超分模型 ${runtime.upscaleModel}` },
    };
    workflow["34"] = {
      inputs: { upscale_model: link("33"), image: outputImages },
      class_type: "ImageUpscaleWithModel",
      _meta: { title: `${upscaleModelLabel(runtime.upscaleModel)} 逐帧超分` },
    };
    if ((config.rtxUpscaleScale || 2) !== nativeUpscaleScale) {
      workflow["35"] = {
        inputs: {
          image: link("34"),
          upscale_method: "lanczos",
          scale_by: (config.rtxUpscaleScale || 2) / nativeUpscaleScale,
        },
        class_type: "ImageScaleBy",
        _meta: { title: `缩放到 ${config.rtxUpscaleScale || 2}× 目标尺寸` },
      };
      outputImages = link("35");
    } else {
      outputImages = link("34");
    }
  } else if (config.rtxUpscale && runtime.rtxSuperResolution) {
    workflow["33"] = {
      inputs: {
        images: outputImages,
        resize_type: "scale by multiplier",
        "resize_type.scale": config.rtxUpscaleScale || 2,
        quality: config.rtxUpscaleQuality || "ULTRA",
      },
      class_type: "RTXVideoSuperResolution",
      _meta: { title: "RTX 视频超分" },
    };
    outputImages = link("33");
  }

  (workflow["16"] as { inputs: Record<string, unknown> }).inputs.images = outputImages;

  return { workflow, length, width: size.width, height: size.height, aspectRatio };
}

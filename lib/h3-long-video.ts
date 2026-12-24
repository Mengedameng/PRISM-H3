import {
  buildImageWorkflow,
  type GenerationConfig,
  type H3RuntimeConfig,
  nearestFrameCount,
  safeTitle,
} from "@/lib/h3-workflow";

export const MOTION_CONTEXT_DEFAULT_FRAMES = 5 as const;
export const MOTION_CONTEXT_FALLBACK_FRAMES = 22 as const;
export const MOTION_CONTEXT_AUDIO_FRAMES = 24 as const;
export const MOTION_CONTEXT_SEAM_FADE_MS = 6 as const;
export const LONG_VIDEO_MIN_SEGMENTS = 2;
export const LONG_VIDEO_MAX_SEGMENTS = 8;

export type MotionContextLength =
  | typeof MOTION_CONTEXT_DEFAULT_FRAMES
  | typeof MOTION_CONTEXT_FALLBACK_FRAMES;

export type MotionContextSegment = {
  chainId: string;
  segmentIndex: number;
  segmentCount: number;
  contextLength?: MotionContextLength;
  audioContextLength?: number;
};

export type MotionContextGenerationConfig = GenerationConfig & {
  motionContext: MotionContextSegment;
};

export type MotionContextFramePlan = {
  sampleFrames: number;
  trimFrames: number;
  deliveryFrames: number;
  deliverySeconds: number;
};

type WorkflowNode = {
  inputs: Record<string, unknown>;
  class_type: string;
  _meta?: Record<string, unknown>;
};

function link(node: string, output = 0): [string, number] {
  return [node, output];
}

export function sanitizeChainId(value: string) {
  const clean = value.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  if (!clean) throw new Error("续接项目编号无效");
  return clean;
}

export function planMotionContextFrames(
  targetSeconds: number,
  segmentIndex: number,
  contextLength: MotionContextLength = MOTION_CONTEXT_DEFAULT_FRAMES,
): MotionContextFramePlan {
  if (!Number.isFinite(targetSeconds) || targetSeconds < 1 || targetSeconds > 15) {
    throw new Error("每段目标时长必须在1～15秒之间");
  }
  if (!Number.isInteger(segmentIndex) || segmentIndex < 1) throw new Error("续接段序号无效");
  const trimFrames = segmentIndex === 1 ? 0 : contextLength;
  const desiredSampleFrames = Math.round(targetSeconds * 24) + trimFrames;
  const sampleFrames = nearestFrameCount(desiredSampleFrames / 24);
  const deliveryFrames = sampleFrames - trimFrames;
  if (deliveryFrames <= 0) throw new Error("续接段交付帧数无效");
  return {
    sampleFrames,
    trimFrames,
    deliveryFrames,
    deliverySeconds: deliveryFrames / 24,
  };
}

export function buildMotionContextWorkflow(
  config: MotionContextGenerationConfig,
  runtime: H3RuntimeConfig,
) {
  const { motionContext } = config;
  const chainId = sanitizeChainId(motionContext.chainId);
  const segmentIndex = Number(motionContext.segmentIndex);
  const segmentCount = Number(motionContext.segmentCount);
  if (!Number.isInteger(segmentCount) || segmentCount < LONG_VIDEO_MIN_SEGMENTS || segmentCount > LONG_VIDEO_MAX_SEGMENTS) {
    throw new Error(`续接段数必须在${LONG_VIDEO_MIN_SEGMENTS}～${LONG_VIDEO_MAX_SEGMENTS}之间`);
  }
  if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > segmentCount) {
    throw new Error("续接段序号超出项目范围");
  }
  const contextLength = motionContext.contextLength || MOTION_CONTEXT_DEFAULT_FRAMES;
  if (![MOTION_CONTEXT_DEFAULT_FRAMES, MOTION_CONTEXT_FALLBACK_FRAMES].includes(contextLength)) {
    throw new Error("续接画面上下文只允许5帧或内部22帧回退值");
  }
  const audioContextLength = motionContext.audioContextLength ?? MOTION_CONTEXT_AUDIO_FRAMES;
  if (!Number.isInteger(audioContextLength) || audioContextLength < 0 || audioContextLength > 240) {
    throw new Error("续接音频上下文参数无效");
  }
  const plan = planMotionContextFrames(config.seconds, segmentIndex, contextLength);
  const built = buildImageWorkflow({
    ...config,
    sampleFrames: plan.sampleFrames,
  }, runtime);
  const workflow = built.workflow as Record<string, WorkflowNode>;
  const chainFolder = `motion-context/chains/${chainId}`;
  const latentPrefix = `${chainFolder}/latent`;

  workflow["40"] = {
    inputs: {
      latent: link("13"),
      filename_prefix: latentPrefix,
      clip_index: segmentIndex,
    },
    class_type: "MiniMaxH3MotionContextSaveLatent",
    _meta: { title: `保存续接潜空间 · 第${segmentIndex}段` },
  };

  if (segmentIndex > 1) {
    workflow["41"] = {
      inputs: {
        latent_path: chainFolder,
        clip_index: segmentIndex - 1,
      },
      class_type: "MiniMaxH3MotionContextLoadLatent",
      _meta: { title: `读取第${segmentIndex - 1}段续接潜空间` },
    };
    workflow["42"] = {
      inputs: {
        conditioning: link("2"),
        vae: link("9"),
        latent: link("2", 1),
        context_length: String(contextLength),
        audio_context_length: audioContextLength,
        context_latent: link("41"),
      },
      class_type: "MiniMaxH3MotionContext",
      _meta: { title: `H3 Motion Context · 默认${contextLength}帧` },
    };
    workflow["11"].inputs.conditioning = link("42");
  }

  workflow["43"] = {
    inputs: {
      images: link("14"),
      audio: link("15"),
      trim_frames: segmentIndex > 1 ? link("42", 1) : 0,
      fps: 24,
      match_tail: true,
      fade_head_ms: segmentIndex > 1 ? MOTION_CONTEXT_SEAM_FADE_MS : 0,
      fade_tail_ms: segmentIndex < segmentCount ? MOTION_CONTEXT_SEAM_FADE_MS : 0,
    },
    class_type: "MiniMaxH3MotionContextTrim",
    _meta: { title: "同步裁切画面与音频 · 接缝保护" },
  };

  let outputImages = link("43");
  if (workflow["30"]?.class_type === "ImageCrop") {
    workflow["30"].inputs.image = outputImages;
    outputImages = link("30");
  }
  if (workflow["33"]?.class_type === "RTXVideoSuperResolution") {
    workflow["33"].inputs.images = outputImages;
    outputImages = link("33");
  }
  workflow["16"].inputs.images = outputImages;
  workflow["16"].inputs.audio = link("43", 1);
  workflow["17"].inputs.filename_prefix = `video/long/${chainId}/S${String(segmentIndex).padStart(2, "0")}_${safeTitle(config.title)}`;

  return {
    ...built,
    workflow,
    chainId,
    segmentIndex,
    segmentCount,
    ...plan,
  };
}

export function buildLongVideoAssemblyWorkflow(config: {
  chainId: string;
  title: string;
  storedVideos: string[];
}) {
  const chainId = sanitizeChainId(config.chainId);
  if (config.storedVideos.length < LONG_VIDEO_MIN_SEGMENTS || config.storedVideos.length > LONG_VIDEO_MAX_SEGMENTS) {
    throw new Error(`合并视频数量必须在${LONG_VIDEO_MIN_SEGMENTS}～${LONG_VIDEO_MAX_SEGMENTS}之间`);
  }
  const workflow: Record<string, WorkflowNode> = {};
  let imageLink: [string, number] | null = null;
  let audioLink: [string, number] | null = null;

  config.storedVideos.forEach((storedVideo, index) => {
    const loadId = String(100 + index * 4);
    const componentsId = String(101 + index * 4);
    workflow[loadId] = {
      inputs: { file: storedVideo },
      class_type: "LoadVideo",
      _meta: { title: `读取续接段 ${index + 1}` },
    };
    workflow[componentsId] = {
      inputs: { video: link(loadId) },
      class_type: "GetVideoComponents",
      _meta: { title: `拆分续接段 ${index + 1}` },
    };
    if (!imageLink || !audioLink) {
      imageLink = link(componentsId, 0);
      audioLink = link(componentsId, 1);
      return;
    }
    const imageConcatId = String(102 + index * 4);
    const audioConcatId = String(103 + index * 4);
    workflow[imageConcatId] = {
      inputs: { image1: imageLink, image2: link(componentsId, 0) },
      class_type: "ImageBatch",
      _meta: { title: `拼接画面至第${index + 1}段` },
    };
    workflow[audioConcatId] = {
      inputs: { audio1: audioLink, audio2: link(componentsId, 1), direction: "after" },
      class_type: "AudioConcat",
      _meta: { title: `拼接音频至第${index + 1}段` },
    };
    imageLink = link(imageConcatId);
    audioLink = link(audioConcatId);
  });

  workflow["190"] = {
    inputs: { images: imageLink, audio: audioLink, fps: 24, bit_depth: 8 },
    class_type: "CreateVideo",
    _meta: { title: "合成长视频" },
  };
  workflow["191"] = {
    inputs: {
      video: link("190"),
      filename_prefix: `video/long/${chainId}/FINAL_${safeTitle(config.title)}`,
      format: "auto",
      codec: "auto",
    },
    class_type: "SaveVideo",
    _meta: { title: "保存无缝长视频" },
  };
  return workflow;
}

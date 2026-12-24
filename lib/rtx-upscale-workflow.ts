import { inferUpscaleModelScale, upscaleModelLabel } from "@/lib/upscale-model";

export type RtxUpscaleQuality = "LOW" | "MEDIUM" | "HIGH" | "ULTRA";

function safeTitle(value: string) {
  return value.trim().replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 48) || "VIDEO";
}

function link(node: string, output = 0): [string, number] {
  return [node, output];
}

export function buildRtxUpscaleWorkflow(config: {
  storedVideo: string;
  title: string;
  scale: number;
  quality: RtxUpscaleQuality;
}) {
  return {
    "1": { inputs: { file: config.storedVideo }, class_type: "LoadVideo", _meta: { title: "输入视频" } },
    "2": { inputs: { video: link("1") }, class_type: "GetVideoComponents", _meta: { title: "保留画面、音轨、帧率与位深" } },
    "3": {
      inputs: {
        images: link("2", 0),
        resize_type: "scale by multiplier",
        "resize_type.scale": config.scale,
        quality: config.quality,
      },
      class_type: "RTXVideoSuperResolution",
      _meta: { title: `RTX 视频超分 ${config.scale}× ${config.quality}` },
    },
    "4": {
      inputs: { images: link("3"), fps: link("2", 2), audio: link("2", 1), bit_depth: link("2", 3) },
      class_type: "CreateVideo",
      _meta: { title: "按原帧率与音轨重新封装" },
    },
    "5": {
      inputs: {
        filename_prefix: `video/PRISM_H3_UPSCALE_${safeTitle(config.title)}_${String(config.scale).replace(".", "P")}X_${config.quality}`,
        format: "auto",
        codec: "auto",
        video: link("4"),
      },
      class_type: "SaveVideo",
      _meta: { title: "保存超分视频" },
    },
  };
}

export function buildModelUpscaleWorkflow(config: {
  storedVideo: string;
  title: string;
  scale: number;
  model: string;
}) {
  const nativeScale = inferUpscaleModelScale(config.model);
  const modelLabel = upscaleModelLabel(config.model);
  const workflow: Record<string, unknown> = {
    "1": { inputs: { file: config.storedVideo }, class_type: "LoadVideo", _meta: { title: "输入视频" } },
    "2": { inputs: { video: link("1") }, class_type: "GetVideoComponents", _meta: { title: "保留画面、音轨、帧率与位深" } },
    "3": { inputs: { model_name: config.model }, class_type: "UpscaleModelLoader", _meta: { title: `加载 ${config.model}` } },
    "4": { inputs: { upscale_model: link("3"), image: link("2", 0) }, class_type: "ImageUpscaleWithModel", _meta: { title: `${modelLabel} 逐帧超分` } },
  };
  let outputImages = link("4");
  if (config.scale !== nativeScale) {
    workflow["5"] = {
      inputs: { image: link("4"), upscale_method: "lanczos", scale_by: config.scale / nativeScale },
      class_type: "ImageScaleBy",
      _meta: { title: `缩放到 ${config.scale}× 目标尺寸` },
    };
    outputImages = link("5");
  }
  workflow["6"] = {
    inputs: { images: outputImages, fps: link("2", 2), audio: link("2", 1), bit_depth: link("2", 3) },
    class_type: "CreateVideo",
    _meta: { title: "按原帧率与音轨重新封装" },
  };
  workflow["7"] = {
    inputs: {
      filename_prefix: `video/PRISM_H3_UPSCALE_${safeTitle(config.title)}_${String(config.scale).replace(".", "P")}X_MODEL`,
      format: "auto",
      codec: "auto",
      video: link("6"),
    },
    class_type: "SaveVideo",
    _meta: { title: "保存 AI 超分视频" },
  };
  return workflow;
}

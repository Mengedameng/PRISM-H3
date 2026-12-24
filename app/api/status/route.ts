import { h3ProgressSnapshot } from "@/lib/h3-progress-broker";
import { COMFY_URL, comfyFetch } from "@/lib/comfy";
import { getH3Capabilities } from "@/lib/h3-capabilities";

type QueueJobKind = "generate" | "upscale" | "face-refine" | "long-video" | "other";

function queueJob(item: unknown) {
  if (!Array.isArray(item) || typeof item[1] !== "string") return null;
  const graph = item[2] && typeof item[2] === "object"
    ? item[2] as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>
    : {};
  const extra = item[3] && typeof item[3] === "object"
    ? item[3] as Record<string, unknown>
    : {};
  const consoleData = extra.h3_local_console && typeof extra.h3_local_console === "object"
    ? extra.h3_local_console as Record<string, unknown>
    : {};
  const operation = String(consoleData.operation || "");
  const classTypes = new Set(Object.values(graph).map((node) => node.class_type || ""));
  let kind: QueueJobKind = "other";
  if (operation === "video-upscale" || (
    classTypes.has("LoadVideo") &&
    (classTypes.has("RTXVideoSuperResolution") || classTypes.has("ImageUpscaleWithModel")) &&
    !classTypes.has("MiniMaxH3ImageToVideo") &&
    !classTypes.has("MiniMaxH3ReferenceToVideo")
  )) kind = "upscale";
  else if (operation.startsWith("motion-context") || operation.startsWith("herrgotts") || operation === "long-video-assembly") kind = "long-video";
  else if (operation === "face-refine" || (classTypes.has("H3FaceStitch") && !consoleData.auto_face_refine)) kind = "face-refine";
  else if (operation === "generate" || classTypes.has("MiniMaxH3ImageToVideo") || classTypes.has("MiniMaxH3ReferenceToVideo")) kind = "generate";

  const loadVideo = Object.values(graph).find((node) => node.class_type === "LoadVideo");
  const upscale = Object.values(graph).find((node) => node.class_type === "RTXVideoSuperResolution");
  return {
    promptId: item[1],
    kind,
    operation,
    title: String(consoleData.title || ""),
    source: String(loadVideo?.inputs?.file || ""),
    scale: Number(consoleData.rtx_upscale_scale || upscale?.inputs?.["resize_type.scale"] || 0),
    quality: String(consoleData.rtx_upscale_quality || upscale?.inputs?.quality || ""),
  };
}

export async function GET() {
  try {
    const progress = h3ProgressSnapshot();
    const [queueResponse, statsResponse, capabilities] = await Promise.all([
      comfyFetch("/queue"),
      comfyFetch("/system_stats"),
      getH3Capabilities(),
    ]);
    const queue = await queueResponse.json();
    const stats = await statsResponse.json();
    const device = stats.devices?.[0] || {};
    const runningItems = Array.isArray(queue.queue_running) ? queue.queue_running : [];
    const pendingItems = Array.isArray(queue.queue_pending)
      ? [...queue.queue_pending].sort((left, right) => {
          const leftPriority = Array.isArray(left) && typeof left[0] === "number" ? left[0] : Number.MAX_SAFE_INTEGER;
          const rightPriority = Array.isArray(right) && typeof right[0] === "number" ? right[0] : Number.MAX_SAFE_INTEGER;
          return leftPriority - rightPriority;
        })
      : [];
    const runningJobs = runningItems.map(queueJob).filter(Boolean);
    const pendingJobs = pendingItems.map(queueJob).filter(Boolean);

    return Response.json({
      ok: true,
      online: true,
      comfyUrl: COMFY_URL,
      comfyWebsocketUrl: "",
      comfyProgressUrl: "/api/progress",
      progress,
      running: runningItems.length,
      pending: pendingItems.length,
      runningPromptId: runningJobs[0]?.promptId || "",
      pendingPromptIds: pendingJobs.map((job) => job?.promptId || "").filter(Boolean),
      runningJobs,
      pendingJobs,
      device: device.name || "未知显卡",
      vramTotal: device.vram_total || 0,
      vramFree: device.vram_free || 0,
      comfyVersion: stats.system?.comfyui_version || "未知",
      refModelAvailable: capabilities.referenceReady,
      runtimeProfile: process.env.PRISM_H3_RUNTIME_PROFILE || "",
      capabilities,
    });
  } catch (error) {
    return Response.json({
      ok: false,
      online: false,
      error: error instanceof Error ? error.message : "无法连接 ComfyUI",
    });
  }
}

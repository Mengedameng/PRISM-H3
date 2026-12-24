import { comfyFetch, jsonError } from "@/lib/comfy";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { buildModelUpscaleWorkflow, buildRtxUpscaleWorkflow, type RtxUpscaleQuality } from "@/lib/rtx-upscale-workflow";
import { chooseUpscaleModelForScale } from "@/lib/upscale-model";

function validStoredFile(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("..") && !/^[a-zA-Z]:[\\/]/.test(value);
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { storedVideo?: string; title?: string; scale?: number; quality?: RtxUpscaleQuality };
    if (!validStoredFile(body.storedVideo)) return Response.json({ ok: false, error: "输入视频路径无效" }, { status: 400 });
    if (typeof body.scale !== "number" || body.scale < 1 || body.scale > 4) return Response.json({ ok: false, error: "RTX超分倍率必须在1～4倍之间" }, { status: 400 });
    if (!(["LOW", "MEDIUM", "HIGH", "ULTRA"] as string[]).includes(body.quality || "")) return Response.json({ ok: false, error: "RTX超分质量选项无效" }, { status: 400 });
    const capabilities = await getH3Capabilities(true);
    if (!capabilities.videoSuperResolutionAvailable) {
      return Response.json({ ok: false, error: "当前后端没有可用的视频超分模型或运行时" }, { status: 409 });
    }
    const baseConfig = {
      storedVideo: body.storedVideo!,
      title: body.title || "外部视频",
      scale: body.scale!,
    };
    const upscaleModel = chooseUpscaleModelForScale(capabilities.models.upscale, body.scale!);
    const workflow = capabilities.videoSuperResolutionBackend === "model"
      ? buildModelUpscaleWorkflow({ ...baseConfig, model: upscaleModel })
      : buildRtxUpscaleWorkflow({ ...baseConfig, quality: body.quality! });
    const response = await comfyFetch("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: workflow,
        // The workbench uses the same progress channel as generation and
        // separates jobs by prompt id/type in the UI.
        client_id: "h3-local-console",
        extra_data: { h3_local_console: { operation: "video-upscale", title: body.title, rtx_upscale: true, rtx_upscale_scale: body.scale, rtx_upscale_quality: body.quality, upscale_backend: capabilities.videoSuperResolutionBackend, upscale_model: upscaleModel } },
      }),
    });
    const result = await response.json();
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number });
  } catch (error) {
    return jsonError(error);
  }
}

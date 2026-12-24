import { comfyFetch, jsonError } from "@/lib/comfy";
import { inferUpscaleModelScale, upscaleModelLabel } from "@/lib/upscale-model";

type Node = { class_type?: string; inputs?: Record<string, unknown> };
type Entry = {
  prompt?: [unknown, unknown, Record<string, Node>];
  outputs?: Record<string, { images?: Array<{ filename?: string; subfolder?: string; type?: string }> }>;
  status?: { status_str?: string; completed?: boolean; messages?: Array<[string, { timestamp?: number; exception_message?: string }?]> };
};

function find(graph: Record<string, Node>, name: string) {
  return Object.entries(graph).find(([, node]) => node.class_type === name);
}

export async function GET() {
  try {
    const raw = await (await comfyFetch("/history?max_items=80")).json() as Record<string, Entry>;
    const items = Object.entries(raw).map(([promptId, entry]) => {
      const graph = entry.prompt?.[2] || {};
      if (find(graph, "MiniMaxH3ImageToVideo") || find(graph, "MiniMaxH3ReferenceToVideo")) return null;
      const load = find(graph, "LoadVideo");
      const upscale = find(graph, "RTXVideoSuperResolution") || find(graph, "ImageUpscaleWithModel");
      const modelName = String(find(graph, "UpscaleModelLoader")?.[1].inputs?.model_name || "");
      const nativeScale = inferUpscaleModelScale(modelName);
      const postScale = Number(find(graph, "ImageScaleBy")?.[1].inputs?.scale_by || 1);
      const save = find(graph, "SaveVideo");
      if (!load || !upscale || !save) return null;
      const media = entry.outputs?.[save[0]]?.images?.[0];
      const messages = entry.status?.messages || [];
      const startedAt = messages.find((item) => item[0] === "execution_start")?.[1]?.timestamp || 0;
      const completedAt = messages.find((item) => item[0] === "execution_success" || item[0] === "execution_error")?.[1]?.timestamp || 0;
      const error = messages.find((item) => item[0] === "execution_error")?.[1]?.exception_message || "";
      return {
        promptId,
        status: error ? "error" : entry.status?.completed && media?.filename ? "success" : "running",
        startedAt,
        completedAt,
        error,
        source: String(load[1].inputs?.file || ""),
        scale: Number(upscale[1].inputs?.["resize_type.scale"] || nativeScale * postScale),
        quality: String(upscale[1].inputs?.quality || (upscale[1].class_type === "ImageUpscaleWithModel" ? upscaleModelLabel(modelName) : "")),
        filename: media?.filename || "",
        subfolder: media?.subfolder || "",
        type: media?.type || "output",
      };
    }).filter(Boolean).sort((a, b) => (b?.startedAt || 0) - (a?.startedAt || 0));
    return Response.json({ ok: true, items });
  } catch (error) {
    return jsonError(error);
  }
}

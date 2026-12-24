import { comfyFetch, jsonError } from "@/lib/comfy";
import { resolveLongVideoStatus, type LongVideoHistoryValue } from "@/lib/long-video-status";

export async function GET(request: Request) {
  try {
    const promptId = new URL(request.url).searchParams.get("promptId") || "";
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(promptId)) {
      return Response.json({ ok: false, error: "长视频任务编号无效" }, { status: 400 });
    }
    const result = await resolveLongVideoStatus(promptId, {
      readHistory: async (id) => {
        const raw = await (await comfyFetch(`/history/${encodeURIComponent(id)}`)).json() as Record<string, LongVideoHistoryValue>;
        return raw[id];
      },
      readQueue: async () => await (await comfyFetch("/queue")).json() as { queue_running?: unknown[][]; queue_pending?: unknown[][] },
    });
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return jsonError(error);
  }
}

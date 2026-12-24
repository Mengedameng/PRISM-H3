import { comfyFetch, jsonError } from "@/lib/comfy";

type History = { status?: { completed?: boolean; status_str?: string; messages?: Array<[string, { exception_message?: string }?]> } };

export async function GET(request: Request) {
  try {
    const promptId = new URL(request.url).searchParams.get("promptId") || "";
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(promptId)) return Response.json({ ok: false, error: "数字人任务编号无效" }, { status: 400 });
    const history = await (await comfyFetch(`/history/${encodeURIComponent(promptId)}`)).json() as Record<string, History>;
    const value = history[promptId];
    if (!value) {
      const queue = await (await comfyFetch("/queue")).json() as { queue_running?: unknown[][]; queue_pending?: unknown[][] };
      const queued = [...(queue.queue_running || []), ...(queue.queue_pending || [])].some((item) => item?.[1] === promptId);
      return Response.json({ ok: true, status: queued ? "running" : "missing" });
    }
    const error = value.status?.messages?.find((item) => item?.[0] === "execution_error")?.[1]?.exception_message || "";
    return Response.json({ ok: true, status: error ? "error" : value.status?.completed ? "success" : "running", error });
  } catch (error) { return jsonError(error); }
}

import { comfyFetch, jsonError } from "@/lib/comfy";
import { buildDigitalHumanSegmentReviewWorkflow } from "@/lib/h3-digital-human";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { sanitizeChainId } from "@/lib/h3-herrgotts-video";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { chainId?: string; title?: string; segmentIndex?: number };
    const chainId = sanitizeChainId(String(body.chainId || "")); const segmentIndex = Number(body.segmentIndex);
    if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > 64) return Response.json({ ok: false, error: "数字人分段编号无效" }, { status: 400 });
    const capabilities = await getH3Capabilities(true);
    if (!capabilities.digitalHumanMusicAvailable) return Response.json({ ok: false, error: "当前后端缺少数字人分段审片所需组件" }, { status: 409 });
    const workflow = buildDigitalHumanSegmentReviewWorkflow(chainId, String(body.title || "数字人"), segmentIndex, capabilities.selected);
    const response = await comfyFetch("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: workflow, client_id: "h3-local-console-digital-human", extra_data: { h3_local_console: { operation: "digital-human-segment-review", chain_id: chainId, segment_index: segmentIndex } } }) });
    const result = await response.json() as { prompt_id?: string; number?: number };
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number });
  } catch (error) { return jsonError(error); }
}

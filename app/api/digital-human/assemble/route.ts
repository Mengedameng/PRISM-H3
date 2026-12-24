import { comfyFetch, jsonError } from "@/lib/comfy";
import { buildDigitalHumanAssemblyWorkflow, buildDigitalHumanIndependentAssemblyWorkflow, planDigitalHumanIndependentTransitionShots, planDigitalHumanMusic, type DigitalHumanTransitionPolicy, type DigitalHumanVocalSilence } from "@/lib/h3-digital-human";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { sanitizeChainId } from "@/lib/h3-herrgotts-video";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { chainId?: string; kind?: "music" | "speech"; title?: string; sourceSeconds?: number; independentMusic?: boolean; transitionPolicy?: DigitalHumanTransitionPolicy; vocalSilences?: DigitalHumanVocalSilence[] };
    const chainId = sanitizeChainId(String(body.chainId || ""));
    const plan = planDigitalHumanMusic(Number(body.sourceSeconds));
    const capabilities = await getH3Capabilities(true);
    if (!capabilities.digitalHumanMusicAvailable) return Response.json({ ok: false, error: "当前后端缺少数字人音乐链所需组件" }, { status: 409 });
    const kind = body.kind === "speech" ? "speech" : "music";
    const transitionPolicy: DigitalHumanTransitionPolicy = body.transitionPolicy === "auto-cutaway-over-2p4s" ? "auto-cutaway-over-2p4s" : "none";
    const independentShots = body.independentMusic === true && kind === "music"
      ? planDigitalHumanIndependentTransitionShots(Number(body.sourceSeconds), Array.isArray(body.vocalSilences) ? body.vocalSilences : [], transitionPolicy)
      : [];
    const workflow = independentShots.length
      ? buildDigitalHumanIndependentAssemblyWorkflow(chainId, String(body.title || "音乐演唱数字人"), independentShots, capabilities.selected)
      : buildDigitalHumanAssemblyWorkflow(chainId, String(body.title || (kind === "speech" ? "口播数字人" : "音乐演唱数字人")), plan, capabilities.selected);
    const response = await comfyFetch("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: "h3-local-console-digital-human", extra_data: { h3_local_console: { operation: independentShots.length ? "digital-human-independent-music-assembly" : `digital-human-${kind}-assembly`, transition_policy: transitionPolicy, chain_id: chainId, segment_count: independentShots.length || plan.visibleSegments.length, target_frames: independentShots.length ? Math.ceil(Number(body.sourceSeconds) * 24) : plan.targetFrames, independent_hard_cuts: independentShots.length > 0 } } }),
    });
    const result = await response.json() as { prompt_id?: string; number?: number };
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number, plan, independentShots });
  } catch (error) {
    return jsonError(error);
  }
}

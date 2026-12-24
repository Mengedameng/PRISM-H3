import { comfyFetch, jsonError } from "@/lib/comfy";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { buildHerrgottsAssemblyWorkflow, LONG_VIDEO_MAX_SEGMENTS, LONG_VIDEO_MIN_SEGMENTS, sanitizeChainId } from "@/lib/h3-herrgotts-video";

type MediaItem = { filename?: string; subfolder?: string; type?: string };

function validMedia(item: MediaItem) {
  return typeof item.filename === "string" && item.filename.length > 0 && item.filename.length <= 240 &&
    !item.filename.includes("..") && typeof item.subfolder === "string" && !item.subfolder.includes("..") &&
    ["output", "temp"].includes(item.type || "output");
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { chainId?: string; title?: string; videos?: MediaItem[] };
    const chainId = sanitizeChainId(String(body.chainId || ""));
    const videos = Array.isArray(body.videos) ? body.videos : [];
    if (videos.length < LONG_VIDEO_MIN_SEGMENTS || videos.length > LONG_VIDEO_MAX_SEGMENTS || !videos.every(validMedia)) {
      return Response.json({ ok: false, error: `长视频合并需要${LONG_VIDEO_MIN_SEGMENTS}～${LONG_VIDEO_MAX_SEGMENTS}个有效片段` }, { status: 400 });
    }

    const objectInfo = await (await comfyFetch("/object_info")).json() as Record<string, unknown>;
    for (const node of ["VAELoader", "H3ContinuousStitchSavedChainV11"]) {
      if (!objectInfo[node]) return Response.json({ ok: false, error: `当前后端缺少长视频合并所需的${node}节点` }, { status: 409 });
    }
    const capabilities = await getH3Capabilities(true);
    if (!capabilities.motionContextAvailable) return Response.json({ ok: false, error: "Herrgotts续接节点不完整" }, { status: 409 });
    const runtime = { ...capabilities.selected };
    const workflow = buildHerrgottsAssemblyWorkflow(chainId, body.title || "长视频", videos.length, runtime);
    const response = await comfyFetch("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: workflow,
        client_id: "h3-local-console-long-video",
        extra_data: { h3_local_console: { operation: "long-video-assembly", chain_id: chainId, segment_count: videos.length } },
      }),
    });
    const result = await response.json() as { prompt_id?: string; number?: number };
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number });
  } catch (error) {
    return jsonError(error);
  }
}

import { faceRuntimeReadiness } from '@/lib/face-refine/runtime';
import { COMFY_URL, comfyFetch, jsonError } from "@/lib/comfy";
import { buildFaceWorkflow, validateFaceBatch, buildFaceBatchWorkflow, validFaceInput } from "@/lib/face-refine/workflow";

import { verifyFaceScan } from "@/lib/face-refine/selection";

type Node = { class_type: string; inputs: Record<string, unknown> };
type Entry = {
  prompt?: [unknown, string, Record<string, Node>, { h3_local_console?: Record<string, unknown> }];
  outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }>;
  status?: { status_str?: string; completed?: boolean; messages?: Array<[string, { exception_message?: string; timestamp?: number }]> };
};

function parseEntry(promptId: string, entry: Entry, state?: string) {
  const graph = entry.prompt?.[2] || {};
  if (entry.prompt?.[3]?.h3_local_console?.operation !== "face-refine") return null;
  const find = (name: string) => Object.entries(graph).find(([, node]) => node.class_type === name);
  const metadata = entry.prompt?.[3]?.h3_local_console || {};
  const stages = Array.isArray(metadata.faceStages) ? metadata.faceStages as Array<{ id: string; name: string; saveNode: string }> : [];
  const stageOutputs = stages.map(stage => ({ ...stage, ...entry.outputs?.[stage.saveNode]?.images?.[0] }));
  const save = stages.length ? [stages[stages.length - 1].saveNode] : find("SaveVideo");
  const finalMedia = save ? entry.outputs?.[save[0]]?.images?.[0] : undefined;
  const media = finalMedia || [...stageOutputs].reverse().find(stage => stage.filename);

  const messages = entry.status?.messages || [];
  const failure = messages.find(([event]) => event === "execution_error" || event === "execution_interrupted");
  const failed = failure || entry.status?.status_str === "error";
  return {
    promptId, state: state || (failed ? "error" : entry.status?.completed && finalMedia?.filename ? "success" : "unknown"),
    error: failed ? failure?.[1]?.exception_message || "任务已中断或失败" : "",
    startedAt: messages.find(([event]) => event === "execution_start")?.[1]?.timestamp || Number(entry.prompt?.[3]?.h3_local_console?.startedAt || 0),
    title: String(entry.prompt?.[3]?.h3_local_console?.title || "人脸精修"),
    source: String(find("LoadVideo")?.[1].inputs.file || ""),
    denoise: Number(find("BasicScheduler")?.[1].inputs.denoise || 0),
    seed: Number(find("RandomNoise")?.[1].inputs.noise_seed || 0),
    stages: stageOutputs, completedSubjects: stageOutputs.filter(stage => stage.filename).length, totalSubjects: stages.length || 1, partial: stages.length > 0 && !finalMedia && !!media,
    filename: media?.filename || "", subfolder: media?.subfolder || "", type: media?.type || "output",
  };
}

export async function GET() {
  try {
    const [info, raw, queue] = await Promise.all([
      comfyFetch("/object_info").then(response => response.json()),
      comfyFetch("/history?max_items=200").then(response => response.json()) as Promise<Record<string, Entry>>,
      comfyFetch("/queue").then(response => response.json()),
    ]);
    const items = Object.entries(raw).map(([id, entry]) => parseEntry(id, entry)).filter(item => item !== null);
    for (const [key, state] of [["queue_running", "running"], ["queue_pending", "pending"]]) {
      for (const prompt of queue[key] || []) {
        const item = parseEntry(prompt[1], { prompt }, state);
        if (item) items.push(item);
      }
    }
    return Response.json({ ok: true, backend: COMFY_URL, ...await faceRuntimeReadiness(info), items: items.sort((a, b) => b.startedAt - a.startedAt) });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const batch = Object.hasOwn(body, "subjects");
    if (batch) { try { validateFaceBatch(body); } catch (error) { return jsonError(error, 400); } }
    if (!batch && (!validFaceInput(body.video, ["mp4", "mov", "webm", "mkv"]) || body.image !== undefined && body.image !== '' && !validFaceInput(body.image, ["png", "jpg", "jpeg", "webp"]))) {
      return Response.json({ ok: false, error: "请上传视频，并检查可选参考图的路径" }, { status: 400 });
    }
    if (!batch && (body.prompt !== undefined && (typeof body.prompt !== "string" || body.prompt.length > 12000) || typeof body.denoise !== "number" || !Number.isFinite(body.denoise) || body.denoise < 0.1 || body.denoise > 0.6 || !Number.isSafeInteger(body.seed) || body.seed < 0)) {
      return Response.json({ ok: false, error: "精修参数无效：请检查提示词、重绘强度（0.1～0.6）和非负整数种子" }, { status: 400 });
    }
    const readiness = await faceRuntimeReadiness(await (await comfyFetch("/object_info")).json());
    if (!readiness.available) return Response.json({ ok: false, error: `当前后端缺少：${readiness.missing.join("、")}` }, { status: 409 });
    if (!batch && !body.image && readiness.advancedMissing.includes('ImageFromBatch')) return jsonError(new Error('当前后端缺少自动提取参考图组件 ImageFromBatch'), 409);
    if (batch && !readiness.advancedAvailable) return jsonError(new Error(`多人选脸组件尚未就绪：${readiness.advancedMissing.join("、")}`), 409);
    if (batch) { try {
      const references = verifyFaceScan(body, COMFY_URL, readiness.models.detector);
      for (const subject of body.subjects) subject.referenceFrame = references[subject.id] ?? 0;
    } catch (error) { return jsonError(error, 400); } }
    else body.referenceFrame = 0;
    const built = batch ? buildFaceBatchWorkflow(body, readiness.models) : { workflow: buildFaceWorkflow(body, readiness.models), stages: [] };
    const workflow = built.workflow;
    const result = await (await comfyFetch("/prompt", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: "h3-local-console", extra_data: { h3_local_console: { operation: "face-refine", faceStages: built.stages, faceConfig: batch ? body : undefined, title: String(body.title || "人脸精修").slice(0, 160), startedAt: Date.now() } } }),
    })).json();
    if (!result.prompt_id) throw new Error(result.error?.message || "后端未返回任务编号，请检查队列状态");
    return Response.json({ ok: true, promptId: result.prompt_id });
  } catch (error) { return jsonError(error); }
}

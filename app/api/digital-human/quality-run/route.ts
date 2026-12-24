import { comfyFetch, jsonError } from "@/lib/comfy";
import { buildDigitalHumanQualityWorkflow, type DigitalHumanTaskInput } from "@/lib/h3-digital-human";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { validateCustomFrameSize } from "@/lib/h3-workflow";

function validStoredFile(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("..") && !/^[a-zA-Z]:[\\/]/.test(value);
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Partial<DigitalHumanTaskInput> & { performance?: string };
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(body.chainId || ""))) return Response.json({ ok: false, error: "数字人任务编号无效" }, { status: 400 });
    if (body.kind !== "music" && body.kind !== "speech") return Response.json({ ok: false, error: "数字人任务类型无效" }, { status: 400 });
    if (body.speechSource === "prompt") return Response.json({ ok: false, error: "口型优先路线当前需要真实人声或音乐音频" }, { status: 400 });
    if (body.visualMode !== "first-frame" || !validStoredFile(body.firstFrame)) return Response.json({ ok: false, error: "口型优先路线需要人物已在场景中的成品首帧" }, { status: 400 });
    if (!validStoredFile(body.conditioningAudio)) return Response.json({ ok: false, error: "口型优先路线需要有效的人声条件音频" }, { status: 400 });
    if (!body.resolution || !body.aspectRatio) return Response.json({ ok: false, error: "分辨率或画幅比例无效" }, { status: 400 });
    if (body.resolution === "custom") { const error = validateCustomFrameSize(Number(body.customWidth), Number(body.customHeight)); if (error) return Response.json({ ok: false, error }, { status: 400 }); }
    const capabilities = await getH3Capabilities(true);
    if (!capabilities.digitalHumanQualityAvailable) return Response.json({ ok: false, error: "当前后端缺少已验证口型链所需的I2VA首帧、音频续接或Turbo v4组件" }, { status: 409 });
    const input: Omit<DigitalHumanTaskInput, "segmentIndex"> = {
      chainId: String(body.chainId), kind: body.kind, speechSource: "audio", visualMode: "first-frame",
      title: String(body.title || "口型优先数字人"), prompt: String(body.performance || ""),
      firstFrame: String(body.firstFrame), characterDescription: "", sceneDescription: "", conditioningAudio: String(body.conditioningAudio),
      resolution: body.resolution, aspectRatio: body.aspectRatio, customWidth: body.customWidth, customHeight: body.customHeight,
      seed: Number(body.seed), sourceSeconds: Number(body.sourceSeconds), steps: 6, accelerationModel: "turbo4", sage: false, spectrum: false,
      turboLowVram: Boolean(body.turboLowVram || capabilities.ggufMode || process.env.PRISM_H3_RUNTIME_PROFILE === "8gb_lite"),
    };
    if (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > Number.MAX_SAFE_INTEGER) return Response.json({ ok: false, error: "Seed 格式不正确" }, { status: 400 });
    const runtime = { diffusionModel: capabilities.selected.referenceModel, diffusionLoader: capabilities.selected.referenceModelLoader || "native" as const, textEncoder: capabilities.selected.textEncoder, textEncoderLoader: capabilities.selected.textEncoderLoader || "native" as const, videoVae: capabilities.selected.videoVae, audioVae: capabilities.selected.audioVae, turboLora: capabilities.selected.turboLora, sage: false, spectrum: false, rtxSuperResolution: false };
    const built = buildDigitalHumanQualityWorkflow(input, runtime);
    const response = await comfyFetch("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: built.workflow, client_id: "h3-local-console-digital-human-quality", extra_data: { h3_local_console: { operation: "digital-human-quality-single-workflow", chain_id: input.chainId, segment_count: built.plan.visibleSegments.length, hidden_preroll_frames: built.plan.prerollFrames, target_frames: built.plan.targetFrames, acceleration_model: "turbo4", steps: 6, sage: false, spectrum: false } } }) });
    const result = await response.json() as { prompt_id?: string; number?: number };
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number, plan: built.plan });
  } catch (error) { return jsonError(error); }
}

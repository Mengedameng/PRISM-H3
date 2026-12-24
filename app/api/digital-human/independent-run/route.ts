import { comfyFetch, jsonError } from "@/lib/comfy";
import { buildDigitalHumanIndependentTransitionWorkflow, planDigitalHumanIndependentTransitionShots, type DigitalHumanIndependentSingingAudio, type DigitalHumanTaskInput, type DigitalHumanTransitionPolicy, type DigitalHumanVocalSilence } from "@/lib/h3-digital-human";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { validateCustomFrameSize } from "@/lib/h3-workflow";

function validStoredFile(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("..") && !/^[a-zA-Z]:[\\/]/.test(value);
}

function validSilences(value: unknown): DigitalHumanVocalSilence[] | null {
  if (!Array.isArray(value) || value.length > 256) return null;
  const output: DigitalHumanVocalSilence[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const startSeconds = Number((item as DigitalHumanVocalSilence).startSeconds);
    const endSeconds = Number((item as DigitalHumanVocalSilence).endSeconds);
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || endSeconds <= startSeconds) return null;
    output.push({ startSeconds, endSeconds });
  }
  return output;
}

function validSingingConditioningAudio(value: unknown): DigitalHumanIndependentSingingAudio[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 32) return null;
  const output: DigitalHumanIndependentSingingAudio[] = [];
  for (const item of value) {
    const audio = item as Partial<DigitalHumanIndependentSingingAudio>;
    if (!Number.isInteger(audio.shotIndex) || !Number.isInteger(audio.sourceStartFrame) || !Number.isInteger(audio.sourceEndFrame) || audio.shotIndex! < 1 || audio.sourceStartFrame! < 0 || audio.sourceEndFrame! <= audio.sourceStartFrame! || !validStoredFile(audio.conditioningAudio)) return null;
    output.push({ shotIndex: audio.shotIndex!, sourceStartFrame: audio.sourceStartFrame!, sourceEndFrame: audio.sourceEndFrame!, conditioningAudio: audio.conditioningAudio! });
  }
  return output;
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Partial<DigitalHumanTaskInput> & { transitionPolicy?: unknown; vocalSilences?: unknown; directions?: unknown; singingConditioningAudio?: unknown };
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(body.chainId || ""))) return Response.json({ ok: false, error: "数字人任务编号无效" }, { status: 400 });
    if (body.kind !== "music" || body.speechSource !== "audio") return Response.json({ ok: false, error: "独立过渡镜头链只适用于音乐演唱" }, { status: 400 });
    if (body.visualMode !== "first-frame" && body.visualMode !== "references") return Response.json({ ok: false, error: "数字人视觉素材方式无效" }, { status: 400 });
    if (body.visualMode === "first-frame" && !validStoredFile(body.firstFrame)) return Response.json({ ok: false, error: "首帧模式需要有效的成品首帧" }, { status: 400 });
    for (const file of [body.firstFrame, body.characterImage, body.sceneImage, body.conditioningAudio]) if (file && !validStoredFile(file)) return Response.json({ ok: false, error: "数字人素材参数无效" }, { status: 400 });
    if (!validStoredFile(body.conditioningAudio)) return Response.json({ ok: false, error: "独立过渡镜头链需要有效的人声条件音频" }, { status: 400 });
    if (body.accelerationModel !== "none" && body.accelerationModel !== "turbo4") return Response.json({ ok: false, error: "数字人加速路线无效" }, { status: 400 });
    if (!Number.isInteger(body.steps) || Number(body.steps) < 4 || Number(body.steps) > 30) return Response.json({ ok: false, error: "采样步数必须在4～30之间" }, { status: 400 });
    if (!Number.isInteger(body.seed) || Number(body.seed) < 0 || Number(body.seed) > Number.MAX_SAFE_INTEGER) return Response.json({ ok: false, error: "Seed 格式不正确" }, { status: 400 });
    if (!body.resolution || !body.aspectRatio) return Response.json({ ok: false, error: "分辨率或画幅比例无效" }, { status: 400 });
    if (body.resolution === "custom") { const error = validateCustomFrameSize(Number(body.customWidth), Number(body.customHeight)); if (error) return Response.json({ ok: false, error }, { status: 400 }); }
    const transitionPolicy: DigitalHumanTransitionPolicy = body.transitionPolicy === "auto-cutaway-over-2p4s" ? "auto-cutaway-over-2p4s" : body.transitionPolicy === "none" ? "none" : "none";
    const vocalSilences = validSilences(body.vocalSilences); if (!vocalSilences) return Response.json({ ok: false, error: "分离人声空档数据无效" }, { status: 400 });
    const singingConditioningAudio = validSingingConditioningAudio(body.singingConditioningAudio); if (!singingConditioningAudio) return Response.json({ ok: false, error: "独立演唱分段人声数据无效" }, { status: 400 });
    const sourceSeconds = Number(body.sourceSeconds); const planned = planDigitalHumanIndependentTransitionShots(sourceSeconds, vocalSilences, transitionPolicy);
    const directions = Array.isArray(body.directions) && body.directions.length === planned.length && body.directions.every((value) => typeof value === "string" && value.length <= 1800)
      ? body.directions.map((value) => String(value).trim()) : undefined;
    const capabilities = await getH3Capabilities(true);
    if (!capabilities.digitalHumanMusicAvailable) return Response.json({ ok: false, error: "当前后端缺少数字人所需的 Ref2VA、Herrgotts 音频首段或 LoadAudio 组件" }, { status: 409 });
    if (body.accelerationModel === "turbo4" && !capabilities.turboReady) return Response.json({ ok: false, error: "当前后端未检测到完整Turbo v4节点与LoRA" }, { status: 409 });
    const input: Omit<DigitalHumanTaskInput, "segmentIndex"> & { vocalSilences: DigitalHumanVocalSilence[]; directions?: string[]; singingConditioningAudio?: DigitalHumanIndependentSingingAudio[] } = {
      chainId: String(body.chainId), kind: "music", speechSource: "audio", visualMode: body.visualMode,
      title: String(body.title || "音乐演唱数字人"), prompt: "", firstFrame: body.firstFrame ? String(body.firstFrame) : undefined,
      characterImage: body.characterImage ? String(body.characterImage) : undefined, sceneImage: body.sceneImage ? String(body.sceneImage) : undefined,
      characterDescription: String(body.characterDescription || "").slice(0, 1200), sceneDescription: String(body.sceneDescription || "").slice(0, 1200), conditioningAudio: String(body.conditioningAudio),
      resolution: body.resolution, aspectRatio: body.aspectRatio, customWidth: body.customWidth, customHeight: body.customHeight,
      seed: Number(body.seed), sourceSeconds, steps: body.accelerationModel === "turbo4" ? 6 : Number(body.steps), accelerationModel: body.accelerationModel,
      sage: Boolean(body.sage && capabilities.sageAvailable), spectrum: Boolean(body.spectrum && capabilities.spectrumAvailable && body.accelerationModel === "none"),
      turboLowVram: Boolean(body.turboLowVram || capabilities.ggufMode || process.env.PRISM_H3_RUNTIME_PROFILE === "8gb_lite"), transitionPolicy, vocalSilences, directions, singingConditioningAudio,
    };
    const runtime = { diffusionModel: capabilities.selected.referenceModel, diffusionLoader: capabilities.selected.referenceModelLoader || "native" as const, textEncoder: capabilities.selected.textEncoder, textEncoderLoader: capabilities.selected.textEncoderLoader || "native" as const, videoVae: capabilities.selected.videoVae, audioVae: capabilities.selected.audioVae, turboLora: capabilities.selected.turboLora, sage: capabilities.sageAvailable, spectrum: capabilities.spectrumAvailable, rtxSuperResolution: false };
    const built = buildDigitalHumanIndependentTransitionWorkflow(input, runtime);
    const response = await comfyFetch("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: built.workflow, client_id: "h3-local-console-digital-human-independent", extra_data: { h3_local_console: { operation: "digital-human-independent-music-workflow", transition_policy: transitionPolicy, chain_id: input.chainId, shot_count: built.shots.length, shots: built.shots.map(({ index, role, sourceStartFrame, sourceEndFrame, sampleFrames }) => ({ index, role, source_start_frame: sourceStartFrame, source_end_frame: sourceEndFrame, model_sample_frames: sampleFrames })), acceleration_model: input.accelerationModel, steps: input.steps, sage: input.sage, spectrum: input.spectrum } } }) });
    const result = await response.json() as { prompt_id?: string; number?: number };
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number, shots: built.shots });
  } catch (error) { return jsonError(error); }
}

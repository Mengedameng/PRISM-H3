import { comfyFetch, jsonError } from "@/lib/comfy";
import { buildDigitalHumanPhaseWorkflow, createDigitalHumanPrompt, planDigitalHumanMusic, type DigitalHumanTaskInput } from "@/lib/h3-digital-human";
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
    if (body.speechSource !== "audio" && body.speechSource !== "prompt") return Response.json({ ok: false, error: "口播输入方式无效" }, { status: 400 });
    if (body.visualMode !== "first-frame" && body.visualMode !== "references") return Response.json({ ok: false, error: "数字人视觉素材方式无效" }, { status: 400 });
    if (body.visualMode === "first-frame" && !validStoredFile(body.firstFrame)) return Response.json({ ok: false, error: "首帧模式需要有效的成品首帧" }, { status: 400 });
    for (const file of [body.firstFrame, body.characterImage, body.sceneImage]) {
      if (file && !validStoredFile(file)) return Response.json({ ok: false, error: "数字人图片素材参数无效" }, { status: 400 });
    }
    const needsAudio = body.kind === "music" || body.speechSource === "audio";
    if (needsAudio && !validStoredFile(body.conditioningAudio)) return Response.json({ ok: false, error: "当前模式需要有效的数字人条件音频" }, { status: 400 });
    if (body.accelerationModel !== "none" && body.accelerationModel !== "turbo4") return Response.json({ ok: false, error: "数字人加速路线无效" }, { status: 400 });
    if (!Number.isInteger(body.steps) || Number(body.steps) < 4 || Number(body.steps) > 30) return Response.json({ ok: false, error: "采样步数必须在4～30之间" }, { status: 400 });
    if (!Number.isInteger(body.seed) || Number(body.seed) < 0 || Number(body.seed) > Number.MAX_SAFE_INTEGER) return Response.json({ ok: false, error: "Seed 格式不正确" }, { status: 400 });
    if (!Number.isInteger(body.segmentIndex) || Number(body.segmentIndex) < 0) return Response.json({ ok: false, error: "数字人阶段编号无效" }, { status: 400 });
    if (!body.resolution || !body.aspectRatio) return Response.json({ ok: false, error: "分辨率或画幅比例无效" }, { status: 400 });
    if (body.resolution === "custom") {
      const error = validateCustomFrameSize(Number(body.customWidth), Number(body.customHeight));
      if (error) return Response.json({ ok: false, error }, { status: 400 });
    }
    const plan = planDigitalHumanMusic(Number(body.sourceSeconds));
    if (Number(body.segmentIndex) > plan.visibleSegments.length) return Response.json({ ok: false, error: "数字人阶段超出当前音乐长度" }, { status: 400 });

    const capabilities = await getH3Capabilities(true);
    const lowVram = body.turboLowVram === true || capabilities.ggufMode || process.env.PRISM_H3_RUNTIME_PROFILE === "8gb_lite";
    if (!capabilities.digitalHumanMusicAvailable) {
      return Response.json({ ok: false, error: "当前后端缺少数字人所需的 Ref2VA、Herrgotts 音频续接或 LoadAudio 组件" }, { status: 409 });
    }
    if (body.accelerationModel === "turbo4" && !capabilities.turboReady) return Response.json({ ok: false, error: "当前后端未检测到完整Turbo v4节点与LoRA" }, { status: 409 });
    const input: DigitalHumanTaskInput = {
      chainId: String(body.chainId),
      kind: body.kind,
      speechSource: body.speechSource,
      visualMode: body.visualMode,
      title: String(body.title || (body.kind === "speech" ? "口播数字人" : "音乐演唱数字人")),
      prompt: createDigitalHumanPrompt(String(body.performance || ""), body.kind, {
        speechSource: body.speechSource,
        firstFrame: Boolean(body.firstFrame),
        characterImage: Boolean(body.characterImage),
        sceneImage: Boolean(body.sceneImage),
        characterDescription: String(body.characterDescription || ""),
        sceneDescription: String(body.sceneDescription || ""),
      }),
      firstFrame: body.firstFrame ? String(body.firstFrame) : undefined,
      characterImage: body.characterImage ? String(body.characterImage) : undefined,
      sceneImage: body.sceneImage ? String(body.sceneImage) : undefined,
      characterDescription: String(body.characterDescription || "").slice(0, 1200),
      sceneDescription: String(body.sceneDescription || "").slice(0, 1200),
      conditioningAudio: body.conditioningAudio ? String(body.conditioningAudio) : undefined,
      resolution: body.resolution,
      aspectRatio: body.aspectRatio,
      customWidth: body.customWidth,
      customHeight: body.customHeight,
      seed: Number(body.seed),
      segmentIndex: Number(body.segmentIndex),
      sourceSeconds: Number(body.sourceSeconds),
      steps: body.accelerationModel === "turbo4" ? 6 : Number(body.steps),
      accelerationModel: body.accelerationModel,
      sage: Boolean(body.sage && capabilities.sageAvailable),
      spectrum: Boolean(body.spectrum && capabilities.spectrumAvailable && body.accelerationModel === "none"),
      turboLowVram: lowVram,
    };
    const runtime = {
      diffusionModel: capabilities.selected.referenceModel,
      diffusionLoader: capabilities.selected.referenceModelLoader || "native" as const,
      textEncoder: capabilities.selected.textEncoder,
      textEncoderLoader: capabilities.selected.textEncoderLoader || "native" as const,
      videoVae: capabilities.selected.videoVae,
      audioVae: capabilities.selected.audioVae,
      turboLora: capabilities.selected.turboLora,
      sage: capabilities.sageAvailable,
      spectrum: capabilities.spectrumAvailable,
      rtxSuperResolution: false,
    };
    const built = buildDigitalHumanPhaseWorkflow(input, runtime);
    const response = await comfyFetch("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: built.workflow,
        client_id: "h3-local-console-digital-human",
        extra_data: { h3_local_console: {
          operation: `digital-human-${input.kind}-phase`,
          chain_id: input.chainId,
          phase: built.phase,
          segment_index: input.segmentIndex,
          clip_index: built.clipIndex,
          source_audio_start_frame: built.sourceStartFrame,
          source_seconds: input.sourceSeconds,
          target_frames: built.plan.targetFrames,
          hidden_preroll_frames: built.plan.prerollFrames,
          acceleration_model: input.accelerationModel,
          steps: input.steps,
          sage: input.sage,
          spectrum: input.spectrum,
        } },
      }),
    });
    const result = await response.json() as { prompt_id?: string; number?: number };
    return Response.json({ ok: true, promptId: result.prompt_id, queueNumber: result.number, phase: built.phase, plan: built.plan });
  } catch (error) {
    return jsonError(error);
  }
}

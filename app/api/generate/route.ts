import { ensureH3Progress } from "@/lib/h3-progress-broker";
import { comfyFetch, jsonError } from "@/lib/comfy";
import { getH3Capabilities } from "@/lib/h3-capabilities";
import { chooseUpscaleModelForScale } from "@/lib/upscale-model";
import {
  ASPECT_RATIOS,
  buildImageWorkflow,
  GenerationConfig,
  getFrameSize,
  RESOLUTIONS,
  validateCustomFrameSize,
} from "@/lib/h3-workflow";
import {
  LONG_VIDEO_MAX_SEGMENTS,
  LONG_VIDEO_MIN_SEGMENTS,
  buildHerrgottsWorkflow,
  type HerrgottsSegment,
} from "@/lib/h3-herrgotts-video";
import { generationNeedsRiskConfirmation } from "@/lib/h3-risk";
import { appendAutomaticFaceRefine, faceReadiness } from "@/lib/face-refine/workflow";

function validInteger(value: unknown, min: number, max: number) {
  return Number.isInteger(value) && Number(value) >= min && Number(value) <= max;
}

function validStoredFile(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("..") && !/^[a-zA-Z]:[\\/]/.test(value);
}

function normalizeModelName(value: string) {
  return value.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase();
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as GenerationConfig & {
      confirmRisk?: boolean;
      motionContext?: HerrgottsSegment;
    };
    if (!body.prompt?.trim()) {
      return Response.json({ ok: false, error: "提示词不能为空" }, { status: 400 });
    }
    const accelerationModel = body.accelerationModel || (body.turbo ? "turbo4" : "none");
    if (!["none", "turbo4", "lightx2v-544p-v1", "lightx2v-768p-v1"].includes(accelerationModel)) {
      return Response.json({ ok: false, error: "加速模型选项无效" }, { status: 400 });
    }
    if (!validInteger(body.steps, accelerationModel === "none" ? 5 : 4, 30)) {
      return Response.json({ ok: false, error: accelerationModel === "none" ? "步数必须是5～30的整数" : "加速模型步数必须是4～30的整数" }, { status: 400 });
    }
    if (!validInteger(body.seconds, 1, 15)) {
      return Response.json({ ok: false, error: "时长必须是1～15秒的整数" }, { status: 400 });
    }
    if (!validInteger(body.seed, 0, Number.MAX_SAFE_INTEGER)) {
      return Response.json({ ok: false, error: "Seed格式不正确" }, { status: 400 });
    }
    if (body.resolution !== "custom" && !(body.resolution in RESOLUTIONS)) {
      return Response.json({ ok: false, error: "分辨率选项无效" }, { status: 400 });
    }
    if (body.resolution === "custom") {
      const customSizeError = validateCustomFrameSize(Number(body.customWidth), Number(body.customHeight));
      if (customSizeError) return Response.json({ ok: false, error: customSizeError }, { status: 400 });
    }
    const aspectRatio = body.aspectRatio || "16:9";
    if (!(aspectRatio in ASPECT_RATIOS)) {
      return Response.json({ ok: false, error: "画幅比例选项无效" }, { status: 400 });
    }
    if (body.frameFit && !["cover", "stretch"].includes(body.frameFit)) {
      return Response.json({ ok: false, error: "首尾帧适配方式无效" }, { status: 400 });
    }
    if (accelerationModel !== "none" && body.spectrum) {
      return Response.json({ ok: false, error: "Turbo或LightX2V与Spectrum不能同时启用" }, { status: 400 });
    }
    const customLoras = body.customLoras || (body.customLora ? [body.customLora] : []);
    if (!Array.isArray(customLoras) || customLoras.length > 32) {
      return Response.json({ ok: false, error: "单次生成最多可叠加32个自定义 LoRA" }, { status: 400 });
    }
    const seenLoras = new Set<string>();
    for (const lora of customLoras) {
      const normalizedName = normalizeModelName(String(lora.loraName || ""));
      if (
        typeof lora.id !== "string" || !lora.id || lora.id.length > 80 ||
        typeof lora.displayName !== "string" || !lora.displayName.trim() || lora.displayName.length > 80 ||
        !["style", "character"].includes(lora.category) ||
        !["fl2va", "ref2va", "h3"].includes(lora.targetBranch) ||
        typeof lora.strength !== "number" || !Number.isFinite(lora.strength) || lora.strength < 0.05 || lora.strength > 2 ||
        !normalizedName.startsWith("prism_user/") || !normalizedName.endsWith(".safetensors") || normalizedName.includes("..")
      ) {
        return Response.json({ ok: false, error: "自定义 LoRA 参数无效" }, { status: 400 });
      }
      if (seenLoras.has(normalizedName)) {
        return Response.json({ ok: false, error: "同一个自定义 LoRA 不能重复叠加" }, { status: 400 });
      }
      seenLoras.add(normalizedName);
      if (accelerationModel.startsWith("lightx2v-")) {
        return Response.json({ ok: false, error: "自定义 LoRA 暂未开放与 LightX2V 叠加，请选择原生或 Turbo v4" }, { status: 400 });
      }
      if (body.motionContext) {
        return Response.json({ ok: false, error: "自定义 LoRA 暂未开放用于 Herrgotts 长视频" }, { status: 400 });
      }
      if ((body.mode === "reference" && lora.targetBranch === "fl2va") || (body.mode !== "reference" && lora.targetBranch === "ref2va")) {
        return Response.json({ ok: false, error: "该 LoRA 的 H3 目标分支与当前生成模式不匹配" }, { status: 400 });
      }
    }
    if (
      body.rtxUpscale &&
      (typeof body.rtxUpscaleScale !== "number" ||
        body.rtxUpscaleScale < 1 ||
        body.rtxUpscaleScale > 4)
    ) {
      return Response.json({ ok: false, error: "RTX 超分倍率必须在1～4倍之间" }, { status: 400 });
    }
    if (
      body.rtxUpscale &&
      !["LOW", "MEDIUM", "HIGH", "ULTRA"].includes(body.rtxUpscaleQuality || "")
    ) {
      return Response.json({ ok: false, error: "RTX 超分质量选项无效" }, { status: 400 });
    }
    if (body.mode === "reference") {
      const referenceImages = body.referenceImages || [];
      const referenceVideos = body.referenceVideos || [];
      const referenceAudios = body.referenceAudios || [];
      if (referenceImages.length + referenceVideos.length + referenceAudios.length === 0) {
        return Response.json(
          { ok: false, error: "全能参考模式至少需要上传一个图片、视频或音频素材" },
          { status: 400 },
        );
      }
      if (referenceImages.length > 9 || referenceVideos.length > 3 || referenceAudios.length > 3) {
        return Response.json(
          { ok: false, error: "全能参考最多支持九张图片、三个视频和三个独立音频" },
          { status: 400 },
        );
      }
      if (!referenceImages.every(validStoredFile) || !referenceAudios.every(validStoredFile) || !referenceVideos.every((item) => validStoredFile(item?.file) && validInteger(item?.frames, 48, 360) && typeof item?.useAudio === "boolean")) {
        return Response.json({ ok: false, error: "参考素材参数无效" }, { status: 400 });
      }
      const pictureTags = [...body.prompt.matchAll(/<Picture\s+(\d+)>/gi)]
        .map((match) => Number(match[1]));
      const videoTags = [...body.prompt.matchAll(/<Video\s+(\d+)>/gi)].map((match) => Number(match[1]));
      const audioTags = [...body.prompt.matchAll(/<Audio\s+(\d+)>/gi)].map((match) => Number(match[1]));
      if (!pictureTags.length && !videoTags.length && !audioTags.length) {
        return Response.json(
          { ok: false, error: "参考提示词必须包含至少一个 <Picture n>、<Video n> 或 <Audio n> 标签" },
          { status: 400 },
        );
      }
      const unavailableTag = pictureTags.find(
        (index) => index < 1 || index > referenceImages.length,
      );
      if (unavailableTag) {
        return Response.json(
          { ok: false, error: `提示词使用了 <Picture ${unavailableTag}>，但没有对应的参考图片` },
          { status: 400 },
        );
      }
      const unavailableVideoTag = videoTags.find((index) => index < 1 || index > referenceVideos.length);
      if (unavailableVideoTag) return Response.json({ ok: false, error: `提示词使用了 <Video ${unavailableVideoTag}>，但没有对应的参考视频` }, { status: 400 });
      const audioCount = referenceVideos.filter((item) => item.useAudio).length + referenceAudios.length;
      const unavailableAudioTag = audioTags.find((index) => index < 1 || index > audioCount);
      if (unavailableAudioTag) return Response.json({ ok: false, error: `提示词使用了 <Audio ${unavailableAudioTag}>，但没有对应的视频原声或独立音频` }, { status: 400 });
    }
    const capabilities = await getH3Capabilities(true);
    if (body.autoFaceRefine !== undefined && typeof body.autoFaceRefine !== "boolean") {
      return Response.json({ ok: false, error: "自动人脸精修开关参数无效" }, { status: 400 });
    }
    if (body.autoFaceRefine && (body.motionContext || !capabilities.autoFaceRefineAvailable)) {
      return Response.json({ ok: false, error: body.motionContext ? "自动人脸精修适用于单段生成工作台" : `自动人脸精修缺少：${capabilities.autoFaceRefineUnavailableReason}` }, { status: 409 });
    }
    const lowVramProfile = capabilities.ggufMode || process.env.PRISM_H3_RUNTIME_PROFILE === "8gb_lite";
    if (body.motionContext) {
      const motion = body.motionContext;
      if (!capabilities.motionContextAvailable) {
        return Response.json({ ok: false, error: "当前后端未安装完整的 Herrgotts H3 Infinite v1.2.1 续接节点" }, { status: 409 });
      }
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(motion.chainId || ""))) {
        return Response.json({ ok: false, error: "续接项目编号无效" }, { status: 400 });
      }
      if (!validInteger(motion.segmentCount, LONG_VIDEO_MIN_SEGMENTS, LONG_VIDEO_MAX_SEGMENTS) ||
          !validInteger(motion.segmentIndex, 1, Number(motion.segmentCount))) {
        return Response.json({ ok: false, error: `续接段数必须在${LONG_VIDEO_MIN_SEGMENTS}～${LONG_VIDEO_MAX_SEGMENTS}之间` }, { status: 400 });
      }
      if (body.firstFrame !== undefined && !validStoredFile(body.firstFrame)) return Response.json({ ok: false, error: "首帧参考参数无效" }, { status: 400 });
      if (body.lastFrame !== undefined && !validStoredFile(body.lastFrame)) return Response.json({ ok: false, error: "尾帧参考参数无效" }, { status: 400 });
      const segmentReferences = body.referenceImages || [];
      if (!Array.isArray(segmentReferences) || segmentReferences.length > 9 || !segmentReferences.every(validStoredFile)) {
        return Response.json({ ok: false, error: "本段参考图参数无效" }, { status: 400 });
      }
      const segmentPictureTags = [...body.prompt.matchAll(/<Picture\s+(\d+)>/gi)].map((match) => Number(match[1]));
      const missingSegmentReference = segmentPictureTags.find((referenceIndex) => referenceIndex < 1 || referenceIndex > segmentReferences.length);
      if (missingSegmentReference) {
        return Response.json({ ok: false, error: `本段提示词使用了 <Picture ${missingSegmentReference}>，但没有对应的本段参考图` }, { status: 400 });
      }
    }
    const size = getFrameSize(body.resolution, aspectRatio, body.customWidth, body.customHeight);
    const highRisk = generationNeedsRiskConfirmation({
      width: size.width,
      height: size.height,
      seconds: body.seconds,
      steps: body.steps,
      lowVram: lowVramProfile,
    });
    if (highRisk && !body.confirmRisk) {
      return Response.json(
        {
          ok: false,
          riskConfirmationRequired: true,
          error: lowVramProfile
            ? `${size.width}×${size.height} 在8GB轻量档存在较高显存风险；确认了解风险后仍可提交`
            : `${size.width}×${size.height} 与当前时长、步数组合显存风险较高；确认后仍可提交`,
        },
        { status: 409 },
      );
    }
    if (!capabilities.baseReady) {
      return Response.json(
        { ok: false, error: `当前 ComfyUI 缺少：${capabilities.missing.join("、")}` },
        { status: 409 },
      );
    }
    if (body.mode === "reference" && !capabilities.referenceReady) {
      return Response.json(
        { ok: false, error: "当前 ComfyUI 未安装可用的 H3 Ref2VA 模型或参考节点" },
        { status: 409 },
      );
    }
    if (accelerationModel === "turbo4" && !capabilities.turboReady) {
      return Response.json(
        { ok: false, error: "当前 ComfyUI 未安装完整的 H3 Turbo 节点与 LoRA" },
        { status: 409 },
      );
    }
    if (accelerationModel === "lightx2v-544p-v1" && !capabilities.lightx2v544Ready) {
      return Response.json({ ok: false, error: "当前 ComfyUI 未检测到 LightX2V 8步 544p v1.0 模型或所需节点" }, { status: 409 });
    }
    if (accelerationModel === "lightx2v-768p-v1" && !capabilities.lightx2v768Ready) {
      return Response.json({ ok: false, error: "当前 ComfyUI 未检测到 LightX2V 4步 768p v1.0 模型或所需节点" }, { status: 409 });
    }
    if (body.mode === "reference" && accelerationModel.startsWith("lightx2v-")) {
      return Response.json({ ok: false, error: "LightX2V v1.0 当前仅用于文生、首帧和首尾帧模式，不用于全能参考模式" }, { status: 400 });
    }
    if (body.rtxUpscale && !capabilities.videoSuperResolutionAvailable) {
      return Response.json(
        { ok: false, error: "当前 ComfyUI 没有可用的视频超分模型或运行时" },
        { status: 409 },
      );
    }
    if (body.secondPass && body.motionContext && !capabilities.longVideoSecondPassAvailable) {
      return Response.json({ ok: false, error: "无缝长视频二采所需节点或模型尚未就绪" }, { status: 409 });
    }
    if (body.secondPass) {
      if (!capabilities.secondPassAvailable) {
        return Response.json({ ok: false, error: capabilities.secondPassUnavailableReason }, { status: 409 });
      }
    }

    const diffusionModel = body.mode === "reference"
      ? capabilities.selected.referenceModel
      : capabilities.selected.baseModel;
    const diffusionLoader = body.mode === "reference"
      ? capabilities.selected.referenceModelLoader
      : capabilities.selected.baseModelLoader;
    const usingGguf = diffusionLoader === "gguf" || capabilities.selected.textEncoderLoader === "gguf";
    if (customLoras.length && usingGguf) {
      return Response.json({ ok: false, error: "当前 GGUF 运行档暂未开放自定义 LoRA" }, { status: 409 });
    }
    for (const lora of customLoras) {
      const requested = normalizeModelName(lora.loraName);
      const available = capabilities.models.loras.some((name) => normalizeModelName(name) === requested);
      if (!available) {
        return Response.json({ ok: false, error: "后端尚未识别该自定义 LoRA，请刷新模型列表或重启后端后再试" }, { status: 409 });
      }
    }
    const runtime = {
      diffusionModel,
      diffusionLoader: diffusionLoader || "native",
      textEncoder: capabilities.selected.textEncoder,
      textEncoderLoader: capabilities.selected.textEncoderLoader || "native",
      videoVae: capabilities.selected.videoVae,
      audioVae: capabilities.selected.audioVae,
      turboLora: capabilities.selected.turboLora,
      lightx2v544Lora: capabilities.selected.lightx2v544Lora,
      lightx2v768Lora: capabilities.selected.lightx2v768Lora,
      sage: capabilities.sageAvailable && !usingGguf,
      spectrum: capabilities.spectrumAvailable && !usingGguf,
      rtxSuperResolution: capabilities.rtxSuperResolutionAvailable,
      videoSuperResolutionBackend: capabilities.videoSuperResolutionBackend,
      upscaleModel: chooseUpscaleModelForScale(capabilities.models.upscale, body.rtxUpscaleScale || 2),
      latentUpscaleModel: capabilities.selected.latentUpscaleModel,
    };
    const normalizedBody = { ...body, customLoras };
    const built = body.motionContext
      ? buildHerrgottsWorkflow({ ...normalizedBody, motionContext: body.motionContext }, runtime)
      : buildImageWorkflow(normalizedBody, runtime);
    ensureH3Progress();
    if (body.autoFaceRefine) {
      const readiness = faceReadiness(await (await comfyFetch("/object_info")).json(), true);
      if (!readiness.available) return Response.json({ ok: false, error: `自动人脸精修缺少：${readiness.missing.join("、")}` }, { status: 409 });
      appendAutomaticFaceRefine(built.workflow, readiness.models, body.seed);
    }
    const response = await comfyFetch("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: built.workflow,
        client_id: "h3-local-console",
        extra_data: {
          h3_local_console: {
            title: body.title,
            mode: body.mode,
            target_seconds: body.seconds,
            actual_frames: built.length,
            aspect_ratio: aspectRatio,
            source_width: built.width,
            source_height: built.height,
            frame_fit: body.frameFit || "cover",
            steps: body.steps,
            sage: Boolean(body.sage),
            spectrum: body.spectrum,
            acceleration_model: accelerationModel,
            second_pass: Boolean(body.secondPass),
            auto_face_refine: Boolean(body.autoFaceRefine),
            second_pass_steps: body.secondPass ? 3 : undefined,
            custom_loras: customLoras.map((lora) => ({
              id: lora.id,
              name: lora.displayName,
              file: lora.loraName,
              category: lora.category,
              target_branch: lora.targetBranch,
              strength: lora.strength,
              trigger_words: lora.triggerWords || "",
              sha256: lora.sha256 || "",
            })),
            rtx_upscale: Boolean(body.rtxUpscale),
            rtx_upscale_scale: body.rtxUpscale ? body.rtxUpscaleScale : undefined,
            rtx_upscale_quality: body.rtxUpscale ? body.rtxUpscaleQuality : undefined,
            reference_images: body.referenceImages?.length || 0,
            reference_videos: body.referenceVideos?.length || 0,
            reference_audios: body.referenceAudios?.length || 0,
            ref_image_size: body.mode === "reference" ? "match" : undefined,
            operation: body.motionContext ? "herrgotts-segment" : "generate",
            chain_id: body.motionContext?.chainId,
            segment_index: body.motionContext?.segmentIndex,
            segment_count: body.motionContext?.segmentCount,
            context_frames: body.motionContext ? 22 : undefined,
            sampled_frames: built.length,
            delivery_frames: "deliveryFrames" in built ? built.deliveryFrames : built.length,
          },
        },
      }),
    });
    const result = await response.json();
    return Response.json({
      ok: true,
      promptId: result.prompt_id,
      queueNumber: result.number,
      frames: "deliveryFrames" in built ? built.deliveryFrames : built.length,
      sampledFrames: built.length,
      actualSeconds: "deliverySeconds" in built ? built.deliverySeconds : built.length / 24,
    });
  } catch (error) {
    return jsonError(error);
  }
}

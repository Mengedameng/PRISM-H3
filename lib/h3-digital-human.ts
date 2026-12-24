import { getFrameSize, nearestFrameCount, safeTitle, type AccelerationModel, type AspectRatioKey, type H3RuntimeConfig, type ResolutionKey } from "@/lib/h3-workflow";
import { HERRGOTTS_CONTEXT_FRAMES, sanitizeChainId } from "@/lib/h3-herrgotts-video";

export const DIGITAL_HUMAN_FPS = 24 as const;
export const DIGITAL_HUMAN_PREROLL_SECONDS = 4 as const;
export const DIGITAL_HUMAN_PREROLL_FRAMES = 107 as const;
export const DIGITAL_HUMAN_VISIBLE_SEGMENT_SECONDS = 8 as const;
export const DIGITAL_HUMAN_MIN_SECONDS = 4;
export const DIGITAL_HUMAN_MAX_SECONDS = 180;
export type DigitalHumanKind = "music" | "speech";
export type DigitalHumanAcceleration = Extract<AccelerationModel, "none" | "turbo4">;
export type DigitalHumanSpeechSource = "audio" | "prompt";
export type DigitalHumanVisualMode = "first-frame" | "references";
export type DigitalHumanTransitionPolicy = "none" | "auto-cutaway-over-2p4s";
export type DigitalHumanVocalSilence = { startSeconds: number; endSeconds: number };
export type DigitalHumanTransitionCutaway = DigitalHumanVocalSilence & { index: number; durationSeconds: number };
export type DigitalHumanIndependentShotRole = "opening" | "singing" | "cutaway" | "closing";
export type DigitalHumanIndependentShot = {
  index: number;
  role: DigitalHumanIndependentShotRole;
  sourceStartSeconds: number;
  sourceEndSeconds: number;
  sourceStartFrame: number;
  sourceEndFrame: number;
  deliveryFrames: number;
  sampleFrames: number;
  requestedSeconds: number;
  defaultDirection: string;
};
export type DigitalHumanIndependentSingingAudio = {
  shotIndex: number;
  sourceStartFrame: number;
  sourceEndFrame: number;
  conditioningAudio: string;
};
export const DIGITAL_HUMAN_CUTAWAY_THRESHOLD_SECONDS = 2.4 as const;
export const DIGITAL_HUMAN_EDGE_SILENCE_SECONDS = 1 as const;

type Node = { inputs: Record<string, unknown>; class_type: string; _meta?: Record<string, unknown> };
const link = (id: string, output = 0): [string, number] => [id, output];

export type DigitalHumanPlanSegment = {
  index: number;
  sourceStartFrame: number;
  sampleFrames: number;
  deliveryFrames: number;
  requestedSeconds: number;
};

export type DigitalHumanPlan = {
  sourceSeconds: number;
  turboLowVram?: boolean;
  prerollFrames: number;
  contextFrames: number;
  visibleSegments: DigitalHumanPlanSegment[];
  outputFramesBeforeTrim: number;
  targetFrames: number;
  estimatedMinutes: { low: number; high: number };
};

export type DigitalHumanTaskInput = {
  kind: DigitalHumanKind;
  speechSource: DigitalHumanSpeechSource;
  visualMode: DigitalHumanVisualMode;
  chainId: string;
  title: string;
  prompt: string;
  firstFrame?: string;
  characterImage?: string;
  sceneImage?: string;
  characterDescription: string;
  sceneDescription: string;
  conditioningAudio?: string;
  resolution: ResolutionKey;
  aspectRatio: AspectRatioKey;
  customWidth?: number;
  customHeight?: number;
  seed: number;
  segmentIndex: number;
  sourceSeconds: number;
  steps: number;
  accelerationModel: DigitalHumanAcceleration;
  sage: boolean;
  spectrum: boolean;
  turboLowVram?: boolean;
};

function assertDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < DIGITAL_HUMAN_MIN_SECONDS || seconds > DIGITAL_HUMAN_MAX_SECONDS) {
    throw new Error(`音频时长必须在${DIGITAL_HUMAN_MIN_SECONDS}～${DIGITAL_HUMAN_MAX_SECONDS}秒之间`);
  }
}

/**
 * Converts an input-song duration into legal H3 frame blocks.  The first
 * visible block retains all frames; following blocks deliberately drop the
 * shared Herrgotts head context from the delivered result.
 */
export function planDigitalHumanMusic(sourceSeconds: number): DigitalHumanPlan {
  assertDuration(sourceSeconds);
  const targetFrames = Math.max(nearestFrameCount(sourceSeconds), nearestFrameCount(DIGITAL_HUMAN_MIN_SECONDS));
  // Herrgotts snaps a 4-second/96-frame request upward to the next legal
  // 17k+5 H3 length: 107 frames. Keep this aligned with the 85-frame
  // (107 - 22 context) silence compensation prepared by Electron.
  const prerollFrames = DIGITAL_HUMAN_PREROLL_FRAMES;
  const visibleFrameTarget = nearestFrameCount(DIGITAL_HUMAN_VISIBLE_SEGMENT_SECONDS);
  const segments: DigitalHumanPlanSegment[] = [];
  let delivered = 0;
  let sourceStartFrame = prerollFrames - HERRGOTTS_CONTEXT_FRAMES;
  while (delivered < targetFrames) {
    const legalSampleFrames = visibleFrameTarget;
    const actualDeliveryFrames = segments.length === 0 ? legalSampleFrames : legalSampleFrames - HERRGOTTS_CONTEXT_FRAMES;
    segments.push({
      index: segments.length + 1,
      sourceStartFrame: Math.max(0, sourceStartFrame),
      sampleFrames: legalSampleFrames,
      deliveryFrames: actualDeliveryFrames,
      requestedSeconds: legalSampleFrames / DIGITAL_HUMAN_FPS,
    });
    delivered += actualDeliveryFrames;
    sourceStartFrame += legalSampleFrames - HERRGOTTS_CONTEXT_FRAMES;
  }
  const minutes = Math.max(1, Math.ceil(sourceSeconds / 60));
  return {
    sourceSeconds,
    prerollFrames,
    contextFrames: HERRGOTTS_CONTEXT_FRAMES,
    visibleSegments: segments,
    outputFramesBeforeTrim: delivered,
    targetFrames,
    estimatedMinutes: { low: minutes * 25, high: minutes * 30 },
  };
}

/**
 * Plans only middle-song transition shots. Opening and ending silence remain
 * editorial choices, while a middle silence must be strictly longer than the
 * agreed 2.4-second threshold before it can become an automatic cutaway.
 */
export function planDigitalHumanTransitionCutaways(
  sourceSeconds: number,
  silences: readonly DigitalHumanVocalSilence[],
  policy: DigitalHumanTransitionPolicy,
): DigitalHumanTransitionCutaway[] {
  if (policy === "none") return [];
  assertDuration(sourceSeconds);
  return silences
    .map((silence) => ({
      startSeconds: Math.max(0, Number(silence.startSeconds)),
      endSeconds: Math.min(sourceSeconds, Number(silence.endSeconds)),
    }))
    .filter((silence) => Number.isFinite(silence.startSeconds) && Number.isFinite(silence.endSeconds) && silence.endSeconds > silence.startSeconds)
    // A detector may report a few hundred milliseconds of leading/trailing
    // silence. Those are editorial opening/closing beats, never automatic
    // cutaways, even when their duration happens to exceed the middle rule.
    .filter((silence) => silence.startSeconds > DIGITAL_HUMAN_EDGE_SILENCE_SECONDS && silence.endSeconds < sourceSeconds - DIGITAL_HUMAN_EDGE_SILENCE_SECONDS)
    .map((silence) => ({ ...silence, durationSeconds: silence.endSeconds - silence.startSeconds }))
    .filter((silence) => silence.durationSeconds > DIGITAL_HUMAN_CUTAWAY_THRESHOLD_SECONDS)
    .map((silence, index) => ({ ...silence, index: index + 1 }));
}

function h3FramesForRequestedSeconds(seconds: number) {
  let frames = Math.max(5, Math.floor(seconds * DIGITAL_HUMAN_FPS + 0.5));
  while (frames % 17 !== 5) frames += 1;
  return frames;
}

function independentShotDirection(role: DigitalHumanIndependentShotRole) {
  if (role === "opening") return "正面或三分之四远中景建立人物与环境关系，人物自然准备进入演唱，不使用背影。";
  if (role === "cutaway") return "环境关系镜头或道具、局部特写；如人物入画，仅用三分之四远景，嘴部不成为视觉重点，不使用背影。";
  if (role === "closing") return "正面或三分之四远景自然停留收尾，保留人物与环境关系，不使用背影。";
  return "正面中景连续演唱，嘴部清晰可见，眼神和上半身动作克制自然，镜头保持稳定。";
}

/**
 * Produces an editorial timeline for independent H3 shots. The edge silences
 * remain optional opening/closing beats; only the agreed middle-silence rule
 * creates a cutaway. Delivery frames preserve the original timeline, while
 * sample frames record the longer legal H3 clip used before desktop trimming.
 */
export function planDigitalHumanIndependentTransitionShots(
  sourceSeconds: number,
  silences: readonly DigitalHumanVocalSilence[],
  policy: DigitalHumanTransitionPolicy,
): DigitalHumanIndependentShot[] {
  assertDuration(sourceSeconds);
  const normalized = silences
    .map((silence) => ({ startSeconds: Math.max(0, Number(silence.startSeconds)), endSeconds: Math.min(sourceSeconds, Number(silence.endSeconds)) }))
    .filter((silence) => Number.isFinite(silence.startSeconds) && Number.isFinite(silence.endSeconds) && silence.endSeconds > silence.startSeconds);
  const cutaways = planDigitalHumanTransitionCutaways(sourceSeconds, normalized, policy);
  const leading = normalized.filter((silence) => silence.startSeconds <= DIGITAL_HUMAN_EDGE_SILENCE_SECONDS).sort((a, b) => a.startSeconds - b.startSeconds)[0];
  const trailing = normalized.filter((silence) => silence.endSeconds >= sourceSeconds - DIGITAL_HUMAN_EDGE_SILENCE_SECONDS).sort((a, b) => b.endSeconds - a.endSeconds)[0];
  const openingEnd = Math.min(sourceSeconds, Math.max(0, leading?.endSeconds || 0));
  const closingStart = Math.max(openingEnd, Math.min(sourceSeconds, trailing?.startSeconds ?? sourceSeconds));
  const raw: Array<{ role: DigitalHumanIndependentShotRole; startSeconds: number; endSeconds: number }> = [];
  const add = (role: DigitalHumanIndependentShotRole, startSeconds: number, endSeconds: number) => {
    if (endSeconds - startSeconds > 1 / DIGITAL_HUMAN_FPS) raw.push({ role, startSeconds, endSeconds });
  };
  add("opening", 0, openingEnd);
  let cursor = openingEnd;
  for (const cutaway of cutaways) {
    if (cutaway.startSeconds <= cursor || cutaway.endSeconds > closingStart) continue;
    add("singing", cursor, cutaway.startSeconds);
    add("cutaway", cutaway.startSeconds, cutaway.endSeconds);
    cursor = cutaway.endSeconds;
  }
  add("singing", cursor, closingStart);
  add("closing", closingStart, sourceSeconds);
  if (!raw.length) add("singing", 0, sourceSeconds);
  const targetFrames = Math.ceil(sourceSeconds * DIGITAL_HUMAN_FPS);
  let previousEnd = 0;
  return raw.map((shot, index) => {
    const sourceStartFrame = previousEnd;
    const sourceEndFrame = index === raw.length - 1 ? targetFrames : Math.max(sourceStartFrame + 1, Math.round(shot.endSeconds * DIGITAL_HUMAN_FPS));
    previousEnd = sourceEndFrame;
    const deliveryFrames = sourceEndFrame - sourceStartFrame;
    return {
      index: index + 1,
      role: shot.role,
      sourceStartSeconds: sourceStartFrame / DIGITAL_HUMAN_FPS,
      sourceEndSeconds: sourceEndFrame / DIGITAL_HUMAN_FPS,
      sourceStartFrame,
      sourceEndFrame,
      deliveryFrames,
      sampleFrames: h3FramesForRequestedSeconds(deliveryFrames / DIGITAL_HUMAN_FPS),
      requestedSeconds: deliveryFrames / DIGITAL_HUMAN_FPS,
      defaultDirection: independentShotDirection(shot.role),
    };
  });
}

export function createDigitalHumanPrompt(performance: string, kind: DigitalHumanKind = "music", options?: {
  speechSource?: DigitalHumanSpeechSource;
  firstFrame?: boolean;
  characterImage?: boolean;
  sceneImage?: boolean;
  characterDescription?: string;
  sceneDescription?: string;
}) {
  const direction = performance.trim() || (kind === "speech"
    ? "自然清晰地口播，保持稳定眼神、轻微表情和克制的头部动作"
    : "克制自然地演唱，保持稳定眼神和极小的头部动作");
  const pictureDefinitions: string[] = [];
  let pictureIndex = 1;
  if (options?.characterImage) pictureDefinitions.push(`<Picture ${pictureIndex++}> is the identity and wardrobe reference for <Subject 1>.`);
  if (options?.sceneImage) pictureDefinitions.push(`<Picture ${pictureIndex++}> is the environment, layout, lighting, and prop reference for [Shot 1].`);
  const character = options?.characterDescription?.trim() || "a natural, believable presenter with a clearly visible face";
  const scene = options?.sceneDescription?.trim() || "a coherent environment described by the shot direction";
  const identity = options?.firstFrame
    ? "<Subject 1> is the same person in the native first frame. Preserve the first-frame identity, wardrobe, composition, and scene."
    : `<Subject 1> is ${character}. Preserve one stable identity and wardrobe throughout.`;
  if (kind === "speech" && options?.speechSource === "prompt") return `subject_definitions:
${identity}
${pictureDefinitions.join("\n")}
[Shot 1] takes place in ${scene}.

summary:
[${options?.firstFrame ? "keyframe completion" : "text/reference-to-video"}] One uninterrupted realistic talking portrait. <Subject 1> speaks the exact dialogue and performance described below.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - preserve identity, clothing, composition, scene, voice character, and visible mouth.

detailed_description:
[Shot 1] <Subject 1> (S1) ${direction} Generate a natural voice that follows the written dialogue exactly. Every generated syllable creates prompt, natural lip, jaw, and cheek articulation. Pauses and breaths remain visibly distinct; during silence the lips return to a relaxed resting position. No hand, microphone, or prop blocks the mouth. The camera remains continuous with no forced frozen endpoint.

overall_soundscape:
Use only the written dialogue performed by <Subject 1>; no extra speaker, narration, or sound effects. Keep the voice clear and intelligible.

non_diegetic_music:
N/A.`;
  if (kind === "speech") return `subject_definitions:
${identity}
${pictureDefinitions.join("\n")}
[Shot 1] takes place in ${scene}.
<Audio 1> is the original spoken-voice track for <Subject 1> (S1). Its phonation, syllable timing, pauses, breaths, emotion, and delivery control the visible speech performance.

summary:
[${options?.firstFrame ? "keyframe completion" : "text/reference-to-video"} + audio reference] One uninterrupted realistic talking portrait. <Subject 1> speaks in exact synchrony with <Audio 1> and rests naturally during silence.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - preserve identity, clothing, composition, scene, and visible mouth.
<Audio 1>: reference - use the original speech timing, voice activity, pacing, pauses, breaths, and emotional delivery as the lip-performance condition.

detailed_description:
[Shot 1] <Subject 1> (S1) ${direction} Every audible syllable in <Audio 1> creates prompt, natural lip, jaw, and cheek articulation. Pauses and breaths remain visibly distinct; during silence the lips return to a relaxed resting position. No hand, microphone, or prop blocks the mouth. The camera remains continuous with no forced frozen endpoint.

overall_soundscape:
Follow only <Audio 1>; no added dialogue, narration, ambience, sound effects, or extra voice.

non_diegetic_music:
N/A. The original spoken track is restored as the final audio only after video generation.`;
  return `subject_definitions:
${identity}
${pictureDefinitions.join("\n")}
[Shot 1] takes place in ${scene}.
<Audio 1> is a separated lead-vocal stem. Only audible human phonation, syllable onsets, pauses, and breaths control lip performance.

summary:
[first-frame image-to-video + audio reference] One uninterrupted realistic singing portrait. The person sings only when <Audio 1> contains audible vocals and rests naturally in vocal silence.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - preserve identity, clothing, composition, and visible mouth.
<Audio 1>: reference - use lead-vocal timing only; accompaniment is absent from this conditioning audio.

detailed_description:
[Shot 1] ${direction} Every audible syllable creates natural, prompt lip and jaw articulation. During silence, lips return to a relaxed resting position. No hand, microphone, or prop blocks the mouth; no forced frozen endpoint.

overall_soundscape:
Follow only <Audio 1>; no extra dialogue, ambience, sound effects, or added voice.

non_diegetic_music:
None in the model-conditioning track. The original full music is restored only after video generation.`;
}

export function createDigitalHumanQualityPrompt(performance: string, kind: Exclude<DigitalHumanKind, never> = "music") {
  const direction = performance.trim() || (kind === "speech" ? "自然清晰地口播" : "克制自然地演唱");
  const source = kind === "speech" ? "原始口播人声" : "分离后的主唱人声干声";
  return `subject_definitions:
<Subject 1> is the same person shown in the supplied opening frame. Preserve the exact facial identity, hairstyle, skin tone, wardrobe, seated or standing posture, scene composition, jaw, and unobstructed lips.
<Audio 1> is the ${source}. Only audible human phonation, syllable onsets, consonants, vowels, pauses, and breaths drive the visible mouth performance.

summary:
[first-frame image-to-video + audio reference] One uninterrupted realistic ${kind === "speech" ? "talking" : "singing"} close-up. <Subject 1> ${kind === "speech" ? "speaks" : "sings"} only while <Audio 1> contains an audible voice and rests the mouth during vocal silence. There is no target ending frame.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain facial identity, clothing, first-frame composition, stable chest-up framing, and clearly visible lips.
<Audio 1>: reference - use only voice onset, syllable boundaries, held vowels, consonant closures, pauses, and breathing as the direct lip-performance driver; silence must not be interpreted as speech or singing.

detailed_description:
Stable eye-level chest-up framing, no cut, no zoom, no pull-back, and no reframing. [Shot 1] <Subject 1> ${direction}. Every audible syllable produces a corresponding visible articulation: bilabial consonants close both lips, rounded vowels visibly round the lips, open vowels sustain an appropriate jaw opening, and consonant-to-vowel transitions change promptly. Whenever <Audio 1> contains no audible voice, articulation stops promptly and the lips return to a relaxed closed or nearly closed resting position. Breaths may create minimal natural jaw and cheek motion without forming syllables. Preserve restrained eye movement and tiny natural head motion; no hand, microphone, or prop blocks the mouth. Do not force a frozen endpoint.

overall_soundscape:
No added dialogue, narration, ambience, sound effects, or additional voice. Follow only <Audio 1>.

non_diegetic_music:
None in the model-conditioning track. The original ${kind === "speech" ? "spoken track" : "full song mix"} is restored only after video generation.`;
}

function sharedNodes(input: DigitalHumanTaskInput, runtime: H3RuntimeConfig) {
  if (!Number.isInteger(input.steps) || input.steps < 4 || input.steps > 30) throw new Error("采样步数必须在4～30之间");
  const workflow: Record<string, Node> = {
    "1": runtime.diffusionLoader === "gguf" ? { inputs: { unet_name: runtime.diffusionModel }, class_type: "UnetLoaderGGUF" } : { inputs: { unet_name: runtime.diffusionModel, weight_dtype: "default" }, class_type: "UNETLoader" },
    "2": runtime.textEncoderLoader === "gguf" ? { inputs: { clip_name: runtime.textEncoder, type: "wan" }, class_type: "CLIPLoaderGGUF" } : { inputs: { clip_name: runtime.textEncoder, type: "minimax", device: "default" }, class_type: "CLIPLoader" },
    "3": { inputs: { vae_name: runtime.videoVae }, class_type: "VAELoader" },
    "4": { inputs: { vae_name: runtime.audioVae }, class_type: "VAELoader" },
    "11": { inputs: { sampler_name: "res_multistep" }, class_type: "KSamplerSelect" },
    "12": { inputs: { model: link("1"), scheduler: "simple", steps: input.steps, denoise: 1 }, class_type: "BasicScheduler" },
  };
  if (input.conditioningAudio) workflow["8"] = { inputs: { audio: input.conditioningAudio }, class_type: "LoadAudio", _meta: { title: input.kind === "speech" ? "口播条件音频" : "分离后的人声干声" } };
  if (input.firstFrame) workflow["9"] = { inputs: { image: input.firstFrame }, class_type: "LoadImage", _meta: { title: "数字人成品首帧" } };
  if (input.characterImage) workflow["40"] = { inputs: { image: input.characterImage }, class_type: "LoadImage", _meta: { title: "人物身份参考" } };
  if (input.sceneImage) workflow["41"] = { inputs: { image: input.sceneImage }, class_type: "LoadImage", _meta: { title: "场景参考" } };
  let modelLink = link("1");
  if (input.accelerationModel === "turbo4") {
    if (!runtime.turboLora) throw new Error("当前后端未提供 Turbo v4 LoRA");
    workflow["30"] = { inputs: { model: modelLink, lora_name: runtime.turboLora, strength: 1, low_vram: Boolean(input.turboLowVram) }, class_type: "MiniMaxH3TurboLoRA", _meta: { title: "MiniMax H3 Turbo LoRA" } };
    workflow["11"] = { inputs: {}, class_type: "MiniMaxH3TurboSampler", _meta: { title: "MiniMax H3 Turbo 采样器" } };
    modelLink = link("30");
  } else {
    workflow["31"] = { inputs: { model: modelLink, shift_video: 12, shift_audio: 3 }, class_type: "MiniMaxH3SigmaShift", _meta: { title: "原生 Sigma Shift 12/3" } };
    modelLink = link("31");
  }
  if (runtime.sage && input.sage) {
    workflow["32"] = { inputs: { model: modelLink }, class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch", _meta: { title: "SageAttention" } };
    modelLink = link("32");
  }
  if (runtime.spectrum && input.spectrum && input.accelerationModel === "none") {
    workflow["33"] = { inputs: { enabled: true, blend_weight: 0.5, degree: 4, ridge_lambda: 0.1, window_size: 2, flex_window: 0.75, warmup_steps: 5, tail_actual_steps: 1, max_history: 8, debug: false, history_storage: "system_ram", model: modelLink }, class_type: "SpectrumApplyMiniMaxH3", _meta: { title: "Spectrum 保守策略" } };
    modelLink = link("33");
  }
  workflow["12"].inputs.model = modelLink;
  return { workflow, modelLink };
}

/** Builds exactly one resumable phase: hidden pre-roll or one visible segment. */
export function buildDigitalHumanPhaseWorkflow(input: DigitalHumanTaskInput, runtime: H3RuntimeConfig) {
  const plan = planDigitalHumanMusic(input.sourceSeconds);
  const chainId = sanitizeChainId(input.chainId);
  const size = getFrameSize(input.resolution, input.aspectRatio, input.customWidth, input.customHeight);
  const segment = plan.visibleSegments[input.segmentIndex - 1];
  if (!Number.isInteger(input.segmentIndex) || input.segmentIndex < 0 || (!segment && input.segmentIndex !== 0)) {
    throw new Error("数字人阶段编号无效");
  }
  const { workflow, modelLink } = sharedNodes(input, runtime);
  const prefix = `h3_continuous/prism-digital-human/${chainId}/clip`;
  const isPreroll = input.segmentIndex === 0;
  const clipIndex = isPreroll ? 1 : input.segmentIndex + 1;
  const duration = isPreroll ? DIGITAL_HUMAN_PREROLL_SECONDS : segment!.requestedSeconds;
  const sourceStartFrame = isPreroll ? 0 : segment!.sourceStartFrame;
  if (isPreroll) {
    workflow["20"] = { inputs: { clip: link("2"), vae: link("3"), audio_start_frame: 0, ref_image_size: "match", prompt: input.prompt, width: size.width, height: size.height, duration,
      ...(input.conditioningAudio ? { audio_vae: link("4"), reference_audio: link("8") } : {}),
      ...(input.firstFrame ? { first_frame: link("9") } : {}),
      ...(input.characterImage ? { character_image: link("40") } : {}),
      ...(input.sceneImage ? { scene_image: link("41") } : {}) }, class_type: "H3ContinuousDigitalHumanStartV14", _meta: { title: "数字人隐藏预热：灵活视觉参考" } };
  } else {
    workflow["10"] = { inputs: { latent_path: `h3_continuous/prism-digital-human/${chainId}`, clip_index: clipIndex - 1 }, class_type: "H3ContinuousLoadLatent" };
    const previousAudioSourceStartFrame = input.segmentIndex === 1 ? 0 : plan.visibleSegments[input.segmentIndex - 2]!.sourceStartFrame;
    const continuationInputs = { clip: link("2"), vae: link("3"), previous_latent: link("10"), handover: link("10", 3), prompt: input.prompt, width: size.width, height: size.height, duration, context_frames: String(HERRGOTTS_CONTEXT_FRAMES), handover_mode: "manual", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 0, ref_image_size: "match" };
    workflow["20"] = input.conditioningAudio
      ? { inputs: { ...continuationInputs, audio_vae: link("4"), reference_audio: link("8"), previous_audio_source_start_frame: previousAudioSourceStartFrame }, class_type: "H3ContinuousAudioContinueV12", _meta: { title: `可见段 S${String(input.segmentIndex).padStart(2, "0")}：续接 + 条件音频` } }
      : { inputs: continuationInputs, class_type: "H3ContinuousContinueV11", _meta: { title: `可见段 S${String(input.segmentIndex).padStart(2, "0")}：文字口播续接` } };
  }
  workflow["21"] = { inputs: { model: modelLink, conditioning: link("20") }, class_type: "BasicGuider" };
  workflow["22"] = { inputs: { noise_seed: input.seed + input.segmentIndex }, class_type: "RandomNoise" };
  workflow["23"] = { inputs: { noise: link("22"), guider: link("21"), sampler: link("11"), sigmas: link("12"), latent_image: link("20", 1) }, class_type: "SamplerCustomAdvanced" };
  workflow["24"] = { inputs: { latent: link("23"), ...(isPreroll || input.segmentIndex === 1 ? {} : { head_context_frames: link("20", 2) }), filename_prefix: prefix, clip_index: clipIndex }, class_type: "H3ContinuousSaveLatent", _meta: { title: isPreroll ? "保存隐藏预热潜变量" : `保存可见段 S${String(input.segmentIndex).padStart(2, "0")} 潜变量` } };
  return { workflow, plan, phase: isPreroll ? "preroll" as const : "segment" as const, clipIndex, sourceStartFrame, width: size.width, height: size.height };
}

function nonVocalShotDirection(role: Exclude<DigitalHumanIndependentShotRole, "singing">) {
  if (role === "opening") return "A medium-wide three-quarter establishing shot. <Subject 1> occupies one side of the frame, looks slightly past the lens, and keeps her mouth angled away from the camera; the environment and her calm pre-performance posture are the visual priority.";
  if (role === "cutaway") return "A deliberate environment-and-prop relationship shot. Keep <Subject 1> distant or three-quarter turned, with her mouth too small, angled away, or softly out of focus to read; the prop and surrounding space are the visual priority.";
  return "A medium-wide three-quarter closing shot. <Subject 1> lowers her gaze slightly and holds a calm finishing posture with her mouth angled away from the camera; preserve the environment relationship instead of using a back view.";
}

function createDigitalHumanIndependentNoVocalPrompt(direction: string, role: Exclude<DigitalHumanIndependentShotRole, "singing">) {
  const requestedDirection = direction.trim() || independentShotDirection(role);
  return `subject_definitions:
<Subject 1> is the same woman in <Picture 1>; preserve her face, hairstyle, wardrobe, and overall realistic music-video identity.
<Picture 1> is an identity and wardrobe reference only, not a required first-frame composition.

summary:
[reference generation] The target is a silent independent ${role} insert featuring <Subject 1>, with no reference audio and no visible singing performance. ${requestedDirection}

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - preserve the woman's identity, wardrobe, and restrained performance style from <Picture 1>.
<Picture 1>: partially_preserved - use it only for identity and wardrobe; create a new editorial composition for the silent insert.

detailed_description:
The target video is a realistic, naturally lit music-video insert with stable exposure and a calm, deliberate editorial rhythm.
[Shot 1] ${nonVocalShotDirection(role)} The supplied direction is respected only where it does not expose a readable mouth: ${requestedDirection} There is no singing, speaking, mouthing, lip articulation, dialogue, or narration. The camera remains stable with no cut, zoom, pull-back, or reframing. Do not use a back-view composition; preserve an intentional three-quarter, environment, or prop-led composition instead.

overall_soundscape:
No vocal, dialogue, narration, music-conditioning track, ambience, or sound effect is generated for this shot.

non_diegetic_music:
N/A. The original full song mix is restored only after all independent shots are edited together.`;
}

function formatPromptTime(seconds: number, boundary: "start" | "end" = "end") {
  // Keep a silence instruction strictly inside the detector interval: starts
  // round up and ends round down, matching the accepted S02 04.363–06.580 cue.
  const milliseconds = Math.max(0, boundary === "start" ? Math.ceil(seconds * 1000) : Math.floor(seconds * 1000));
  const minutes = Math.floor(milliseconds / 60000);
  const wholeSeconds = Math.floor((milliseconds % 60000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(remainder).padStart(3, "0")}`;
}

function createDigitalHumanIndependentSingingPrompt(
  direction: string,
  shot: DigitalHumanIndependentShot,
  vocalSilences: readonly DigitalHumanVocalSilence[],
) {
  const localSilences = vocalSilences
    .map((silence) => ({ startSeconds: Math.max(silence.startSeconds, shot.sourceStartSeconds) - shot.sourceStartSeconds, endSeconds: Math.min(silence.endSeconds, shot.sourceEndSeconds) - shot.sourceStartSeconds }))
    .filter((silence) => silence.endSeconds - silence.startSeconds > 0.04);
  const silenceInstruction = localSilences.length
    ? localSilences.map((silence) => `Between ${formatPromptTime(silence.startSeconds, "start")}–${formatPromptTime(silence.endSeconds, "end")}, <Audio 1> contains a genuine instrumental interval with no human vocal; lips rest naturally without syllables, mouthing, or invented articulation.`).join(" ")
    : "There is no internal instrumental interval in this vocal segment; do not invent extra syllables beyond <Audio 1>.";
  return `subject_definitions:
<Subject 1> is the woman in <Picture 1>, preserving the same face, hairstyle, wardrobe, centered eye-level chest-up framing, and unobstructed lips.
<Picture 1> is the exact first frame and composition anchor for [Shot 1].
<Audio 1> is the separated lead-vocal stem beginning at this shot's first audible vocal frame, with no accompaniment and no silent lead-in.

summary:
[keyframe completion + audio reference] The target is a ${formatPromptTime(shot.requestedSeconds)} continuous realistic singing portrait of <Subject 1>, starting exactly from <Picture 1> and driven only by <Audio 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain the woman's identity, wardrobe, centered chest-up framing, and readable mouth from <Picture 1>.
<Picture 1> ([Shot 1] first frame): fully_preserved - the shot begins exactly from its composition and appearance.
<Audio 1>: reference - its vocal timing drives the visible lip, jaw, and cheek articulation without copying the stem into the final deliverable audio.

detailed_description:
The target video is a realistic, stable, continuous music-performance portrait with natural lighting and restrained movement.
[Shot 1] The shot begins exactly from <Picture 1>. <Subject 1> begins immediate restrained direct-to-camera singing with natural lip, jaw, and cheek articulation synchronized only to each audible syllable in <Audio 1>. ${direction.trim() || independentShotDirection("singing")} ${silenceInstruction} The camera remains locked with no cut, zoom, pull-back, or reframing. Keep eye movement and head motion small and natural; do not add speech, humming, extra lyrics, or mouth movement without an audible vocal.

overall_soundscape:
Follow only <Audio 1>; no added dialogue, narration, ambience, sound effects, or extra voice.

non_diegetic_music:
None in the model-conditioning track. The original full song mix is restored only after video generation.`;
}

/**
 * One Comfy prompt samples every planned shot independently. No shot consumes
 * a previous latent or handover: the later stitch is an intentional hard edit,
 * and Electron trims each legal H3 clip back to the original music timeline.
 */
export function buildDigitalHumanIndependentTransitionWorkflow(
  input: Omit<DigitalHumanTaskInput, "segmentIndex"> & { transitionPolicy: DigitalHumanTransitionPolicy; vocalSilences: readonly DigitalHumanVocalSilence[]; directions?: readonly string[]; singingConditioningAudio?: readonly DigitalHumanIndependentSingingAudio[] },
  runtime: H3RuntimeConfig,
) {
  if (input.kind !== "music" || !input.conditioningAudio) throw new Error("独立过渡镜头链需要分离后的人声条件音频");
  const shots = planDigitalHumanIndependentTransitionShots(input.sourceSeconds, input.vocalSilences, input.transitionPolicy);
  const size = getFrameSize(input.resolution, input.aspectRatio, input.customWidth, input.customHeight);
  const { workflow, modelLink } = sharedNodes({ ...input, segmentIndex: 0 }, runtime);
  const prefix = `h3_continuous/prism-digital-human/${sanitizeChainId(input.chainId)}/independent`;
  for (const shot of shots) {
    const base = 100 + (shot.index - 1) * 10;
    const conditioning = String(base); const guider = String(base + 1); const noise = String(base + 2); const sampler = String(base + 3); const save = String(base + 4);
    const direction = input.directions?.[shot.index - 1] || shot.defaultDirection;
    const alignedAudio = shot.role === "singing" && input.firstFrame
      ? input.singingConditioningAudio?.find((audio) => audio.shotIndex === shot.index && audio.sourceStartFrame === shot.sourceStartFrame && audio.sourceEndFrame === shot.sourceEndFrame)
      : undefined;
    if (alignedAudio) {
      const audioNode = String(base + 5);
      workflow[audioNode] = { inputs: { audio: alignedAudio.conditioningAudio }, class_type: "LoadAudio", _meta: { title: `独立演唱镜头 ${shot.index}：从本段起唱裁切的人声` } };
      workflow[conditioning] = {
        inputs: {
          clip: link("2"), vae: link("3"), audio_vae: link("4"), reference_audio: link(audioNode), audio_start_frame: 0,
          prompt: createDigitalHumanIndependentSingingPrompt(direction, shot, input.vocalSilences), width: size.width, height: size.height, duration: shot.requestedSeconds, first_frame: link("9"),
        },
        class_type: "H3ContinuousAudioStartI2VV13",
        _meta: { title: `独立演唱镜头 ${shot.index}：本段起唱人声对齐，不读取上一镜头潜变量` },
      };
    } else if (shot.role !== "singing" && input.firstFrame) {
      workflow[conditioning] = {
        inputs: {
          clip: link("2"), vae: link("3"), audio_vae: link("4"),
          prompt: createDigitalHumanIndependentNoVocalPrompt(direction, shot.role), width: size.width, height: size.height, length: shot.sampleFrames, ref_image_size: "match",
          "ref_images.ref_image_0": link("9"),
        },
        class_type: "MiniMaxH3ReferenceToVideo",
        _meta: { title: `独立无声镜头 ${shot.index}：身份参考、无音频条件、不读取上一镜头潜变量` },
      };
    } else {
      workflow[conditioning] = {
        inputs: {
          clip: link("2"), vae: link("3"),
          prompt: shot.role === "singing" ? createDigitalHumanIndependentSingingPrompt(direction, shot, input.vocalSilences) : createDigitalHumanIndependentNoVocalPrompt(direction, shot.role),
          width: size.width, height: size.height, duration: shot.requestedSeconds, ref_image_size: "match",
          ...(input.firstFrame ? { first_frame: link("9") } : {}),
          ...(input.characterImage ? { character_image: link("40") } : {}),
          ...(input.sceneImage ? { scene_image: link("41") } : {}),
        },
        class_type: "H3ContinuousDigitalHumanStartV14",
        _meta: { title: `独立镜头 ${shot.index}：${shot.role}，不读取上一镜头潜变量` },
      };
    }
    workflow[guider] = { inputs: { model: modelLink, conditioning: link(conditioning) }, class_type: "BasicGuider" };
    workflow[noise] = { inputs: { noise_seed: input.seed + shot.index }, class_type: "RandomNoise" };
    workflow[sampler] = { inputs: { noise: link(noise), guider: link(guider), sampler: link("11"), sigmas: link("12"), latent_image: link(conditioning, 1) }, class_type: "SamplerCustomAdvanced" };
    workflow[save] = { inputs: { latent: link(sampler), filename_prefix: prefix, clip_index: shot.index }, class_type: "H3ContinuousSaveLatent", _meta: { title: `保存独立镜头 ${shot.index}` } };
  }
  return { workflow, shots, width: size.width, height: size.height };
}

export function buildDigitalHumanIndependentAssemblyWorkflow(chainIdValue: string, title: string, shots: readonly DigitalHumanIndependentShot[], runtime: Pick<H3RuntimeConfig, "videoVae" | "audioVae">) {
  if (!shots.length) throw new Error("独立过渡镜头链没有可合并的镜头");
  const chainId = sanitizeChainId(chainIdValue);
  return {
    "1": { inputs: { vae_name: runtime.videoVae }, class_type: "VAELoader" },
    "2": { inputs: { vae_name: runtime.audioVae }, class_type: "VAELoader" },
    "3": { inputs: { video_vae: link("1"), audio_vae: link("2"), latent_prefix: `h3_continuous/prism-digital-human/${chainId}/independent`, first_clip: 1, last_clip: shots.length, filename_prefix: `video/digital-human/${chainId}/MODEL_${safeTitle(title)}_independent`, video_crossfade_frames: 0, audio_crossfade_ms: 0, luminance_match: false, luminance_fade_frames: 0, max_luminance_correction_percent: 0, crf: 18, max_safe_tail_bridge_frames: 0, allow_missing_handover_manual_tail: true, missing_handover_manual_tail_frames: 0 }, class_type: "H3ContinuousStitchSavedChainV11", _meta: { title: "独立镜头硬切拼接：不使用潜变量续接" } },
  } satisfies Record<string, Node>;
}

export function buildDigitalHumanAssemblyWorkflow(chainIdValue: string, title: string, plan: DigitalHumanPlan, runtime: Pick<H3RuntimeConfig, "videoVae" | "audioVae">) {
  const chainId = sanitizeChainId(chainIdValue);
  return {
    "1": { inputs: { vae_name: runtime.videoVae }, class_type: "VAELoader" },
    "2": { inputs: { vae_name: runtime.audioVae }, class_type: "VAELoader" },
    "3": { inputs: { video_vae: link("1"), audio_vae: link("2"), latent_prefix: `h3_continuous/prism-digital-human/${chainId}/clip`, first_clip: 2, last_clip: plan.visibleSegments.length + 1, filename_prefix: `video/digital-human/${chainId}/MODEL_${safeTitle(title)}`, video_crossfade_frames: 4, audio_crossfade_ms: 15, luminance_match: false, luminance_fade_frames: 16, max_luminance_correction_percent: 10, crf: 18, max_safe_tail_bridge_frames: 2, allow_missing_handover_manual_tail: true, missing_handover_manual_tail_frames: 0 }, class_type: "H3ContinuousStitchSavedChainV11" },
  } satisfies Record<string, Node>;
}

export function buildDigitalHumanSegmentReviewWorkflow(chainIdValue: string, title: string, segmentIndex: number, runtime: Pick<H3RuntimeConfig, "videoVae" | "audioVae">) {
  const chainId = sanitizeChainId(chainIdValue);
  if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > 64) throw new Error("数字人分段编号无效");
  const clipIndex = segmentIndex + 1; const label = `S${String(segmentIndex).padStart(2, "0")}`;
  return {
    "1": { inputs: { vae_name: runtime.videoVae }, class_type: "VAELoader" },
    "2": { inputs: { vae_name: runtime.audioVae }, class_type: "VAELoader" },
    "3": { inputs: { video_vae: link("1"), audio_vae: link("2"), latent_prefix: `h3_continuous/prism-digital-human/${chainId}/clip`, first_clip: clipIndex, last_clip: clipIndex, filename_prefix: `video/digital-human/${chainId}/MODEL_REVIEW_${label}_${safeTitle(title)}`, video_crossfade_frames: 0, audio_crossfade_ms: 0, luminance_match: false, luminance_fade_frames: 0, max_luminance_correction_percent: 0, crf: 18, max_safe_tail_bridge_frames: 0, allow_missing_handover_manual_tail: true, missing_handover_manual_tail_frames: 0 }, class_type: "H3ContinuousStitchSavedChainV11" },
  } satisfies Record<string, Node>;
}

/**
 * Quality-first route reproduced from T-20260820-008: one Comfy prompt keeps
 * every continuation latent in memory. It intentionally requires one approved
 * first frame, Turbo v4 at six steps, no Sage/Spectrum and an audio condition.
 */
export function buildDigitalHumanQualityWorkflow(input: Omit<DigitalHumanTaskInput, "segmentIndex">, runtime: H3RuntimeConfig) {
  if (!input.firstFrame || !input.conditioningAudio) throw new Error("口型优先路线需要成品首帧和人声音频");
  if (input.visualMode !== "first-frame") throw new Error("口型优先路线当前只接受人物已在场景中的成品首帧");
  const locked: DigitalHumanTaskInput = { ...input, segmentIndex: 0, accelerationModel: "turbo4", steps: 6, sage: false, spectrum: false };
  const plan = planDigitalHumanMusic(input.sourceSeconds); const size = getFrameSize(input.resolution, input.aspectRatio, input.customWidth, input.customHeight);
  const { workflow, modelLink } = sharedNodes(locked, runtime); const prefix = `h3_continuous/prism-digital-human/${sanitizeChainId(input.chainId)}/clip`;
  const prerollPrompt = createDigitalHumanQualityPrompt("保持首帧构图，克制自然地表演", input.kind);
  workflow["100"] = { inputs: { clip: link("2"), vae: link("3"), audio_vae: link("4"), reference_audio: link("8"), audio_start_frame: 0, prompt: prerollPrompt, width: size.width, height: size.height, duration: DIGITAL_HUMAN_PREROLL_SECONDS, first_frame: link("9") }, class_type: "H3ContinuousAudioStartI2VV13", _meta: { title: "口型优先：隐藏预热首帧" } };
  workflow["101"] = { inputs: { model: modelLink, conditioning: link("100") }, class_type: "BasicGuider" };
  workflow["102"] = { inputs: { noise_seed: input.seed }, class_type: "RandomNoise" };
  workflow["103"] = { inputs: { noise: link("102"), guider: link("101"), sampler: link("11"), sigmas: link("12"), latent_image: link("100", 1) }, class_type: "SamplerCustomAdvanced" };
  workflow["104"] = { inputs: { latent: link("103"), filename_prefix: prefix, clip_index: 1 }, class_type: "H3ContinuousSaveLatent" };
  let previousConditioning = "100"; let previousSampler = "103";
  for (const segment of plan.visibleSegments) {
    const base = 200 + (segment.index - 1) * 10; const conditioning = String(base); const guider = String(base + 1); const noise = String(base + 2); const sampler = String(base + 3); const save = String(base + 4);
    const performance = input.prompt || (input.kind === "speech" ? "自然清晰地口播" : "克制自然地演唱");
    workflow[conditioning] = { inputs: { clip: link("2"), vae: link("3"), audio_vae: link("4"), reference_audio: link("8"), previous_audio_source_start_frame: link(previousConditioning, previousConditioning === "100" ? 2 : 5), previous_latent: link(previousSampler, 0), prompt: createDigitalHumanQualityPrompt(performance, input.kind), width: size.width, height: size.height, duration: segment.requestedSeconds, context_frames: String(HERRGOTTS_CONTEXT_FRAMES), handover_mode: "manual", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 0, ref_image_size: "match" }, class_type: "H3ContinuousAudioContinueV12", _meta: { title: `口型优先：可见段 S${String(segment.index).padStart(2, "0")}` } };
    workflow[guider] = { inputs: { model: modelLink, conditioning: link(conditioning) }, class_type: "BasicGuider" };
    workflow[noise] = { inputs: { noise_seed: input.seed + segment.index }, class_type: "RandomNoise" };
    workflow[sampler] = { inputs: { noise: link(noise), guider: link(guider), sampler: link("11"), sigmas: link("12"), latent_image: link(conditioning, 1) }, class_type: "SamplerCustomAdvanced" };
    workflow[save] = { inputs: { latent: link(sampler), ...(segment.index > 1 ? { head_context_frames: link(conditioning, 2) } : {}), filename_prefix: prefix, clip_index: segment.index + 1 }, class_type: "H3ContinuousSaveLatent" };
    previousConditioning = conditioning; previousSampler = sampler;
  }
  return { workflow, plan, width: size.width, height: size.height };
}

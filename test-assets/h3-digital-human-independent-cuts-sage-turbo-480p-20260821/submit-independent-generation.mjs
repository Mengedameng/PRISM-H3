import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const title = "H3数字人独立分镜自然切镜 480P Sage+Turbo 20260821";
const audioPath = "E:/AI/ComfyUI-H3/ComfyUI/input/h3-digital-human/silence-aware-newperson-20260821/vocals-gated-silence-aware.wav";
const shots = [
  {
    id: "A",
    imagePath: path.join(root, "shot-a-medium.png"),
    audioStartFrame: 128,
    requestedSeconds: 5,
    seed: 2026082131,
    sourceFrameStart: 49,
    sourceFrameEndExclusive: 156,
    finalFrames: 107,
    framing: "stable eye-level medium close-up, centered frontal composition",
    performance: "restrained direct-to-camera singing with minimal head movement",
  },
  {
    id: "B",
    imagePath: path.join(root, "shot-b-waist.png"),
    audioStartFrame: 286,
    requestedSeconds: 4,
    seed: 2026082132,
    sourceFrameStart: 207,
    sourceFrameEndExclusive: 296,
    finalFrames: 89,
    framing: "stable eye-level waist-up composition with more negative space around the performer",
    performance: "soft natural singing with a small breath-led shoulder movement",
  },
  {
    id: "C",
    imagePath: path.join(root, "shot-c-close.png"),
    audioStartFrame: 438,
    requestedSeconds: 6,
    seed: 2026082133,
    sourceFrameStart: 359,
    sourceFrameEndExclusive: 483,
    finalFrames: 124,
    framing: "stable eye-level close-up with the face and mouth clearly readable",
    performance: "emotionally warmer singing with restrained eyes and no exaggerated jaw motion",
  },
];

function link(id, output = 0) {
  return [String(id), output];
}

function node(class_type, inputs, nodeTitle) {
  return { class_type, inputs, _meta: { title: nodeTitle } };
}

async function json(pathname, init) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(body?.error || `${pathname} failed with ${response.status}`);
  return body;
}

async function upload(filePath, subfolder) {
  const bytes = fs.readFileSync(filePath);
  const data = new FormData();
  data.append("image", new Blob([bytes]), path.basename(filePath));
  data.append("type", "input");
  data.append("subfolder", subfolder);
  data.append("overwrite", "true");
  const result = await json("/upload/image", { method: "POST", body: data });
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function shotPrompt(shot) {
  return `subject_definitions:
<Subject 1> is the same adult East Asian woman shown in <Picture 1>, with a short black bob, natural facial proportions, a navy overcoat, a cream ribbed knit top, and clearly visible lips.
<Picture 1> is the exact first frame of this independent music-video shot and defines the initial identity, wardrobe, neutral gray studio background, lighting, and ${shot.framing}.
<Audio 1> is the separated Mandarin lead-vocal stem for this shot. It begins with six frames of silent breathing room before the visible lyric phrase and contains no instrumental accompaniment.

summary:
[keyframe completion + audio reference] Create one independent realistic Mandarin music-video performance shot from <Picture 1>. <Subject 1> follows only the audible human phonation in <Audio 1>; this shot does not continue any previous video latent or inherit any previous mouth state.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain the same recognizable face, short black hair, navy coat, cream knit top, skin tone, and natural facial proportions.
<Picture 1> ([Shot 1] first frame): fully_preserved - preserve its initial composition, studio background, neutral soft lighting, and unobstructed view of the mouth.
<Audio 1>: reference - use its vocal onset, Chinese syllable rhythm, consonant closures, vowel shapes, held notes, breaths, and final vocal offset as the sole lip-performance timing reference.

detailed_description:
The target video uses a natural contemporary studio music-video style with realistic skin texture, soft neutral lighting, restrained performance, and no visual effects.
[Shot 1] The shot begins exactly from <Picture 1>. <Subject 1> holds a relaxed closed or nearly closed mouth during the initial six silent frames, maintaining gentle natural breathing without forming syllables. At the first audible human phonation in <Audio 1>, she begins ${shot.performance}. Her mouth articulation follows each audible syllable promptly: bilabial consonants visibly close both lips, rounded vowels form controlled lip rounding, open vowels use proportional jaw opening, and held notes sustain a stable mouth shape without random chewing motion. Whenever the vocal signal pauses, the articulation stops promptly and the lips return toward a relaxed resting position. Her gaze remains calm and consistent, with only tiny natural eye and head movements. The camera remains locked in the ${shot.framing}; there is no cut, zoom, push-in, reframing, identity drift, additional person, hand obstruction, or independently invented speech. The shot ends naturally after the referenced vocal phrase while keeping the same person and studio environment.

overall_soundscape:
No dialogue, narration, ambience, sound effects, or additional voice is added. Only <Audio 1> controls the visible vocal performance.

non_diegetic_music:
None in the model-conditioning track. The complete original song mix will be restored only in final editing.`;
}

for (const filePath of [audioPath, ...shots.map((shot) => shot.imagePath)]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}

const queue = await json("/queue");
if (queue.queue_running?.length || queue.queue_pending?.length) {
  throw new Error("ComfyUI queue is not empty; refusing duplicate submission");
}

const info = await json("/object_info");
for (const name of [
  "H3ContinuousAudioStartI2VV13",
  "MiniMaxH3TurboLoRA",
  "MiniMaxH3TurboSampler",
  "MiniMaxH3MemoryEfficientSageAttentionPatch",
  "SamplerCustomAdvanced",
  "VAEDecode",
  "CreateVideo",
  "SaveVideo",
  "LoadAudio",
  "LoadImage",
]) {
  if (!info[name]) throw new Error(`Missing required node: ${name}`);
}

const turboLoras = info.MiniMaxH3TurboLoRA?.input?.required?.lora_name?.[0] || [];
const turboLora = "minimax_h3_turbo_v4_step600_ema.safetensors";
if (!turboLoras.includes(turboLora)) throw new Error(`Missing Turbo LoRA: ${turboLora}`);

await json("/free", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ unload_models: true, free_memory: true }),
});

const uploadSubfolder = "h3-digital-human-independent-cuts-sage-turbo-480p-20260821";
const uploadedAudio = await upload(audioPath, uploadSubfolder);
const uploadedShots = {};
for (const shot of shots) uploadedShots[shot.id] = await upload(shot.imagePath, uploadSubfolder);

const workflow = {
  "1": node("UNETLoader", { unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors", weight_dtype: "default" }, "H3 Ref2VA model"),
  "2": node("CLIPLoader", { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" }, "H3 text encoder"),
  "3": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "4": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "5": node("MiniMaxH3TurboLoRA", { model: link(1), lora_name: turboLora, strength: 1, low_vram: false }, "Turbo v4 step600 LoRA"),
  "6": node("MiniMaxH3MemoryEfficientSageAttentionPatch", { model: link(5) }, "SageAttention after Turbo LoRA"),
  "7": node("MiniMaxH3TurboSampler", {}, "Turbo sampler"),
  "8": node("BasicScheduler", { model: link(6), scheduler: "simple", steps: 6, denoise: 1 }, "Turbo 6-step scheduler"),
  "9": node("LoadAudio", { audio: uploadedAudio }, "Silence-gated separated vocal stem"),
  "10": node("LoadImage", { image: uploadedShots.A }, "Shot A first frame"),
  "11": node("LoadImage", { image: uploadedShots.B }, "Shot B first frame"),
  "12": node("LoadImage", { image: uploadedShots.C }, "Shot C first frame"),
};

shots.forEach((shot, index) => {
  const base = 20 + index * 10;
  workflow[String(base)] = node("H3ContinuousAudioStartI2VV13", {
    clip: link(2),
    vae: link(3),
    audio_vae: link(4),
    reference_audio: link(9),
    audio_start_frame: shot.audioStartFrame,
    prompt: shotPrompt(shot),
    width: 864,
    height: 480,
    duration: shot.requestedSeconds,
    first_frame: link(10 + index),
  }, `Independent shot ${shot.id}: no previous latent`);
  workflow[String(base + 1)] = node("BasicGuider", { model: link(6), conditioning: link(base) }, `Shot ${shot.id} guider`);
  workflow[String(base + 2)] = node("RandomNoise", { noise_seed: shot.seed }, `Shot ${shot.id} seed`);
  workflow[String(base + 3)] = node("SamplerCustomAdvanced", {
    noise: link(base + 2),
    guider: link(base + 1),
    sampler: link(7),
    sigmas: link(8),
    latent_image: link(base, 1),
  }, `Shot ${shot.id} independent Sage+Turbo sample`);
  workflow[String(base + 4)] = node("VAEDecode", { samples: link(base + 3), vae: link(3) }, `Shot ${shot.id} video decode`);
  workflow[String(base + 5)] = node("CreateVideo", { images: link(base + 4), fps: 24, bit_depth: 8 }, `Shot ${shot.id} silent model video`);
  workflow[String(base + 6)] = node("SaveVideo", {
    video: link(base + 5),
    filename_prefix: `video/digital-human-independent-cuts-20260821/MODEL_${shot.id}_SageTurbo6`,
    format: "auto",
    codec: "auto",
  }, `Save independent shot ${shot.id}`);
});

const submission = {
  prompt: workflow,
  client_id: "prism-h3-independent-cuts-sage-turbo-480p-20260821",
  extra_data: {
    prism_h3_test: {
      title,
      route: "independent_vocal_shots_plus_natural_silence_cutaways",
      width: 864,
      height: 480,
      fps: 24,
      turbo: "v4_step600",
      steps: 6,
      sage: true,
      spectrum: false,
      previous_latent_context_frames: 0,
      hidden_preroll_frames_per_shot: 6,
      target_final_frames: 532,
      shots: shots.map(({ imagePath, ...shot }) => shot),
    },
  },
};

const submissionPath = path.join(root, "generation-submission.json");
fs.writeFileSync(submissionPath, JSON.stringify({ title, audioPath, uploadedAudio, uploadedShots, submission }, null, 2));

const result = await json("/prompt", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(submission),
});
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);

fs.writeFileSync(path.join(root, "generation-run.json"), JSON.stringify({
  submittedAt: new Date().toISOString(),
  ...result,
  uploadedAudio,
  uploadedShots,
}, null, 2));

console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number, submissionPath }));

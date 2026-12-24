import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const previousTest = "E:/ChatGPT/minimax/test-assets/h3-digital-human-independent-cuts-sage-turbo-480p-20260821";
const audioPath = "E:/AI/ComfyUI-H3/ComfyUI/input/h3-digital-human/silence-aware-newperson-20260821/vocals-gated-silence-aware.wav";
const segments = [
  {
    id: "S01",
    imagePath: path.join(previousTest, "shot-a-medium.png"),
    sourceStartFrame: 0,
    sourceEndFrame: 180,
    audioStartFrame: 85,
    requestedSeconds: 8,
    expectedModelFrames: 192,
    finalFrames: 180,
    seed: 2026082131,
    silenceWindows: "00:00.000-00:02.030 and 00:06.404-00:07.500",
    vocalWindows: "00:02.030-00:06.404",
    framing: "stable eye-level medium close-up, centered frontal composition",
    movement: "gentle breathing, one or two natural blinks, and a very small relaxed head adjustment",
  },
  {
    id: "S02",
    imagePath: path.join(previousTest, "shot-b-waist.png"),
    sourceStartFrame: 180,
    sourceEndFrame: 327,
    audioStartFrame: 265,
    requestedSeconds: 7,
    expectedModelFrames: 175,
    finalFrames: 147,
    seed: 2026082132,
    silenceWindows: "00:00.000-00:01.122 and 00:04.786-00:06.125",
    vocalWindows: "00:01.122-00:04.786",
    framing: "stable eye-level waist-up composition with comfortable negative space",
    movement: "quiet breathing, a natural blink, and a subtle shoulder-weight shift",
  },
  {
    id: "S03",
    imagePath: path.join(previousTest, "shot-c-close.png"),
    sourceStartFrame: 327,
    sourceEndFrame: 532,
    audioStartFrame: 412,
    requestedSeconds: 9,
    expectedModelFrames: 226,
    finalFrames: 205,
    seed: 2026082133,
    silenceWindows: "00:00.000-00:01.285 and 00:06.472-00:08.333",
    vocalWindows: "00:01.285-00:06.472 and only any clearly audible human phonation after 00:08.333",
    framing: "stable eye-level close-up with the whole face, chin, shoulders, and mouth continuously visible",
    movement: "gentle breathing, sparse natural blinks, and restrained eye movement",
  },
];

function link(id, output = 0) {
  return [String(id), output];
}

function node(class_type, inputs, title) {
  return { class_type, inputs, _meta: { title } };
}

async function json(pathname, init) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(body?.error || `${pathname} failed with ${response.status}`);
  return body;
}

async function upload(filePath, subfolder) {
  const data = new FormData();
  data.append("image", new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
  data.append("type", "input");
  data.append("subfolder", subfolder);
  data.append("overwrite", "true");
  const result = await json("/upload/image", { method: "POST", body: data });
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function prompt(segment) {
  return `subject_definitions:
<Subject 1> is the adult East Asian woman shown in <Picture 1>, with a short black bob, natural facial proportions, a navy overcoat, a cream ribbed knit top, and clearly visible lips.
<Picture 1> is the exact first frame of this independent dynamic music-video segment and defines the identity, wardrobe, neutral gray studio background, soft lighting, and ${segment.framing}.
<Audio 1> is the separated and silence-gated Mandarin lead-vocal stem for this complete segment. It contains both genuine vocal phrases and genuine non-vocal intervals, with no instrumental accompaniment.

summary:
[keyframe completion + audio reference] Create one complete, continuously moving, independent realistic music-video segment from <Picture 1>. <Subject 1> stays naturally alive throughout the entire segment, sings only during audible human phonation in <Audio 1>, and rests her mouth during every non-vocal interval. This segment does not continue any previous video latent and does not inherit any previous mouth state.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain the same recognizable face, short black hair, navy coat, cream knit top, skin tone, and natural facial proportions.
<Picture 1> ([Shot 1] first frame): fully_preserved - preserve its initial composition, studio background, neutral lighting, and unobstructed view of the whole mouth.
<Audio 1>: reference - use its audible phonation, Chinese syllable rhythm, consonant closures, vowel shapes, held notes, breaths, and silence intervals as the only timing reference for the lip performance.

detailed_description:
The target is a natural contemporary studio music-video segment with realistic skin texture, soft neutral lighting, restrained performance, and continuous living motion rather than a frozen still.
[Shot 1] The segment begins exactly from <Picture 1> and remains one uncut shot. During ${segment.silenceWindows}, <Subject 1> keeps relaxed closed or nearly closed lips and performs ${segment.movement}; these movements remain visibly natural but never form syllables or follow an imagined beat. During ${segment.vocalWindows}, she performs restrained direct-to-camera singing synchronized only to audible phonation in <Audio 1>. Each audible Chinese syllable produces prompt articulation: bilabial consonants close both lips, rounded vowels use controlled rounding, open vowels use proportional jaw opening, and held notes sustain one stable mouth shape. At every transition from voice to silence, articulation stops promptly and the lips return naturally toward rest. At every transition from silence to voice, articulation begins with the actual vocal onset rather than in advance. The camera remains locked in the ${segment.framing}, with no zoom, push-in, crop drift, reframing, cut, identity change, additional person, hand obstruction, frozen hold, repeated loop, or invented silent singing. The segment ends in natural motion without forcing a static endpoint.

overall_soundscape:
No dialogue, narration, ambience, sound effects, or additional voice is added. Only <Audio 1> controls the visible vocal performance.

non_diegetic_music:
None in the model-conditioning track. The complete original song mix will be restored only during final editing.`;
}

for (const filePath of [audioPath, ...segments.map((item) => item.imagePath)]) {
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

const turboLora = "minimax_h3_turbo_v4_step600_ema.safetensors";
const turboLoras = info.MiniMaxH3TurboLoRA?.input?.required?.lora_name?.[0] || [];
if (!turboLoras.includes(turboLora)) throw new Error(`Missing Turbo LoRA: ${turboLora}`);

await json("/free", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ unload_models: true, free_memory: true }),
});

const uploadSubfolder = "h3-digital-human-three-dynamic-cuts-sage-turbo-480p-20260821";
const uploadedAudio = await upload(audioPath, uploadSubfolder);
const uploadedImages = {};
for (const segment of segments) uploadedImages[segment.id] = await upload(segment.imagePath, uploadSubfolder);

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
  "10": node("LoadImage", { image: uploadedImages.S01 }, "S01 first frame"),
  "11": node("LoadImage", { image: uploadedImages.S02 }, "S02 first frame"),
  "12": node("LoadImage", { image: uploadedImages.S03 }, "S03 first frame"),
};

segments.forEach((segment, index) => {
  const base = 20 + index * 10;
  workflow[String(base)] = node("H3ContinuousAudioStartI2VV13", {
    clip: link(2),
    vae: link(3),
    audio_vae: link(4),
    reference_audio: link(9),
    audio_start_frame: segment.audioStartFrame,
    prompt: prompt(segment),
    width: 864,
    height: 480,
    duration: segment.requestedSeconds,
    first_frame: link(10 + index),
  }, `${segment.id} complete dynamic independent segment`);
  workflow[String(base + 1)] = node("BasicGuider", { model: link(6), conditioning: link(base) }, `${segment.id} guider`);
  workflow[String(base + 2)] = node("RandomNoise", { noise_seed: segment.seed }, `${segment.id} seed`);
  workflow[String(base + 3)] = node("SamplerCustomAdvanced", {
    noise: link(base + 2),
    guider: link(base + 1),
    sampler: link(7),
    sigmas: link(8),
    latent_image: link(base, 1),
  }, `${segment.id} independent Sage+Turbo sample`);
  workflow[String(base + 4)] = node("VAEDecode", { samples: link(base + 3), vae: link(3) }, `${segment.id} decode`);
  workflow[String(base + 5)] = node("CreateVideo", { images: link(base + 4), fps: 24, bit_depth: 8 }, `${segment.id} model video`);
  workflow[String(base + 6)] = node("SaveVideo", {
    video: link(base + 5),
    filename_prefix: `video/digital-human-three-dynamic-cuts-20260821/MODEL_${segment.id}_SageTurbo6`,
    format: "auto",
    codec: "auto",
  }, `Save ${segment.id}`);
});

const submission = {
  prompt: workflow,
  client_id: "prism-h3-three-dynamic-cuts-sage-turbo-480p-20260821",
  extra_data: {
    prism_h3_test: {
      title: "H3 digital human three complete dynamic independent segments",
      route: "three_full_dynamic_segments_natural_cuts_no_latent_handover_no_static_fill",
      width: 864,
      height: 480,
      fps: 24,
      turbo: "v4_step600",
      steps: 6,
      sage: true,
      spectrum: false,
      previous_latent_context_frames: 0,
      static_fill_frames: 0,
      target_final_frames: 532,
      natural_cut_frames: [180, 327],
      segments: segments.map(({ imagePath, ...segment }) => segment),
    },
  },
};

fs.writeFileSync(path.join(root, "generation-submission.json"), JSON.stringify({
  audioPath,
  uploadedAudio,
  uploadedImages,
  submission,
}, null, 2));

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
  uploadedImages,
}, null, 2));

console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number }));

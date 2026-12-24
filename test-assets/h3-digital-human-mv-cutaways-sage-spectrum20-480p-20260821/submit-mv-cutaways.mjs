import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const firstFramePath = "E:/ChatGPT/minimax/test-assets/h3-digital-human-independent-cuts-sage-turbo-480p-20260821/shot-a-medium.png";
const outputPrefix = "video/digital-human-mv-cutaways-spectrum20-20260821";

const clips = [
  { id: "OPENING_HAND", kind: "cutaway", requestedFrames: 56, keepFrames: 49, seed: 2026082151, style: "opening_hand" },
  { id: "SING_01", kind: "sing", requestedFrames: 107, keepFrames: 105, seed: 2026082152, audioFile: "vocals-S01-frame49.wav", duration: 4.25 },
  { id: "CUTAWAY_BACK", kind: "cutaway", requestedFrames: 56, keepFrames: 53, seed: 2026082153, style: "back" },
  { id: "SING_02", kind: "sing", requestedFrames: 90, keepFrames: 88, seed: 2026082154, audioFile: "vocals-S02-frame207.wav", duration: 3.75 },
  { id: "CUTAWAY_CUFF", kind: "cutaway", requestedFrames: 73, keepFrames: 63, seed: 2026082155, style: "cuff" },
  { id: "SING_03", kind: "sing", requestedFrames: 124, keepFrames: 124, seed: 2026082156, audioFile: "vocals-S03-frame358.wav", duration: 5.0 },
  { id: "ENDING_BACK", kind: "cutaway", requestedFrames: 56, keepFrames: 50, seed: 2026082157, style: "ending_back" },
];

function link(id, output = 0) { return [String(id), output]; }
function node(class_type, inputs, title) { return { class_type, inputs, _meta: { title } }; }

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

function cutawayPrompt(style) {
  const descriptions = {
    opening_hand: "A close-up frames only her relaxed hand, cream knit cuff, and the lower edge of the navy coat against the neutral gray studio. Her hand makes one small natural adjustment along the coat seam. Her head, face, and mouth stay completely outside the frame. The camera makes a very slow small lateral slide.",
    back: "A rear three-quarter medium shot shows her short black bob, shoulders, and navy coat against the neutral gray studio. She faces away from the camera and makes one slow natural shoulder turn while her face and mouth remain fully hidden. The camera stays steady with a subtle slow arc of very small amplitude.",
    cuff: "A close-up frames both hands and the cream knit cuff beneath the navy coat sleeve. She gently straightens the cuff once and lets her hands settle. Her head, face, and mouth remain completely outside the frame. The camera holds a stable close detail shot.",
    ending_back: "A medium rear shot shows her short black bob and navy coat as she takes two slow steps away through the neutral gray studio. She never turns her head toward the camera, so her face and mouth remain fully hidden. The camera holds still and lets her move slightly deeper into the frame.",
  };
  return `subject_definitions:
<Subject 1> is the same adult East Asian woman shown in <Picture 1>, with a short black bob, navy coat, cream knit top, and natural body proportions.
<Picture 1> is the visual identity and wardrobe reference for <Subject 1>; it is not the target shot composition.

summary:
[reference generation] A deliberate music-video insert shot derived from <Picture 1>. The shot shows a clearly different composition from the frontal singing portrait and never shows a readable mouth.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain the same short black hair, navy coat, cream knit clothing, skin tone, and natural proportions.
<Picture 1> (identity and wardrobe reference): partially_preserved - preserve the person and clothing while changing to the specified insert-shot composition.

detailed_description:
Realistic contemporary studio music-video photography with soft neutral lighting, natural skin and fabric texture, and restrained movement.
[Shot 1] ${descriptions[style]} This is a single continuous insert shot with no frontal portrait, no visible lip performance, no speaking, no singing, no cut, and no sudden reframing.

overall_soundscape:
No voice, dialogue, singing, narration, or sound effect is generated.

non_diegetic_music:
None in the model-conditioning track. The continuous original song will be restored after generation.`;
}

function singPrompt(index) {
  return `subject_definitions:
<Subject 1> is the woman in <Picture 1>, preserving the same face, short black hair, navy coat, cream knit top, and centered eye-level chest-up framing.
<Picture 1> is the exact first frame and composition of this independent singing shot.
<Audio 1> is separated Mandarin lead-vocal phrase ${index}, beginning at its first audible vocal frame with no instrumental accompaniment and no silent lead-in.

summary:
[keyframe completion + audio reference] A single fixed-camera chest-up singing shot. The woman follows only the vocal performance in <Audio 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - keep the same identity, clothing, scale, framing, and unobstructed lips.
<Picture 1> ([Shot 1] first frame): fully_preserved - keep the same chest-up composition and neutral studio background.
<Audio 1>: reference - follow its vocal onset, Mandarin syllable rhythm, consonant closures, vowels, held notes, breaths, and final vocal offset.

detailed_description:
[Shot 1] The shot begins exactly from <Picture 1>. At the first frame, <Subject 1> immediately begins restrained direct-to-camera singing in sync with the already-audible voice in <Audio 1>. Her mouth follows the audible Mandarin syllables and held notes without exaggerated jaw motion. Her gaze and head remain steady. The camera stays locked in the same eye-level chest-up composition with no cut, zoom, push-in, or reframing. When the referenced vocal phrase reaches its final audible phonation, her articulation stops promptly.

overall_soundscape:
Only <Audio 1> controls the visible vocal performance. No additional voice, dialogue, narration, ambience, or sound effect is added.

non_diegetic_music:
None in the model-conditioning track. The continuous original song will be restored after generation.`;
}

for (const filePath of [firstFramePath, ...clips.filter((clip) => clip.kind === "sing").map((clip) => path.join(root, clip.audioFile))]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}

const queue = await json("/queue");
if (queue.queue_running?.length || queue.queue_pending?.length) throw new Error("ComfyUI queue is not empty; refusing duplicate submission");
const info = await json("/object_info");
for (const name of ["MiniMaxH3ReferenceToVideo", "H3ContinuousAudioStartI2VV13", "MiniMaxH3SigmaShift", "MiniMaxH3MemoryEfficientSageAttentionPatch", "SpectrumApplyMiniMaxH3", "KSamplerSelect", "SamplerCustomAdvanced", "VAEDecode", "CreateVideo", "SaveVideo", "LoadAudio", "LoadImage"]) {
  if (!info[name]) throw new Error(`Missing required node: ${name}`);
}

await json("/free", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ unload_models: true, free_memory: true }),
});

const uploadSubfolder = "h3-digital-human-mv-cutaways-spectrum20-20260821";
const uploadedFirstFrame = await upload(firstFramePath, uploadSubfolder);
const uploadedAudios = {};
for (const clip of clips.filter((item) => item.kind === "sing")) {
  uploadedAudios[clip.id] = await upload(path.join(root, clip.audioFile), uploadSubfolder);
}

const workflow = {
  "1": node("UNETLoader", { unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors", weight_dtype: "default" }, "H3 Ref2VA model"),
  "2": node("CLIPLoader", { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" }, "H3 text encoder"),
  "3": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "4": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "5": node("MiniMaxH3SigmaShift", { model: link(1), shift_video: 12, shift_audio: 3 }, "Native Sigma Shift 12/3"),
  "6": node("MiniMaxH3MemoryEfficientSageAttentionPatch", { model: link(5) }, "SageAttention"),
  "7": node("SpectrumApplyMiniMaxH3", { model: link(6), enabled: true, blend_weight: 0.5, degree: 4, ridge_lambda: 0.1, window_size: 2, flex_window: 0.75, warmup_steps: 5, tail_actual_steps: 1, max_history: 8, debug: false, history_storage: "system_ram" }, "Spectrum conservative profile"),
  "8": node("KSamplerSelect", { sampler_name: "res_multistep" }, "Native res_multistep sampler"),
  "9": node("BasicScheduler", { model: link(7), scheduler: "simple", steps: 20, denoise: 1 }, "Native 20-step scheduler"),
  "11": node("LoadImage", { image: uploadedFirstFrame }, "Shared person reference and singing first frame"),
};

let nextAudioNode = 12;
const audioNodeByClip = {};
for (const clip of clips.filter((item) => item.kind === "sing")) {
  audioNodeByClip[clip.id] = nextAudioNode;
  workflow[String(nextAudioNode)] = node("LoadAudio", { audio: uploadedAudios[clip.id] }, `${clip.id} vocal-only phrase`);
  nextAudioNode += 1;
}

clips.forEach((clip, index) => {
  const base = 30 + index * 10;
  if (clip.kind === "cutaway") {
    workflow[String(base)] = node("MiniMaxH3ReferenceToVideo", {
      clip: link(2), vae: link(3), audio_vae: link(4), prompt: cutawayPrompt(clip.style),
      width: 864, height: 480, length: clip.requestedFrames, ref_image_size: "match",
      "ref_images.ref_image_0": link(11),
    }, `${clip.id} mouth-hidden Ref2VA insert shot`);
  } else {
    const singIndex = clips.filter((item) => item.kind === "sing").findIndex((item) => item.id === clip.id) + 1;
    workflow[String(base)] = node("H3ContinuousAudioStartI2VV13", {
      clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(audioNodeByClip[clip.id]), audio_start_frame: 0,
      prompt: singPrompt(singIndex), width: 864, height: 480, duration: clip.duration, first_frame: link(11),
    }, `${clip.id} vocal-only I2VA from first audible frame`);
  }
  workflow[String(base + 1)] = node("BasicGuider", { model: link(7), conditioning: link(base) }, `${clip.id} guider`);
  workflow[String(base + 2)] = node("RandomNoise", { noise_seed: clip.seed }, `${clip.id} seed`);
  workflow[String(base + 3)] = node("SamplerCustomAdvanced", { noise: link(base + 2), guider: link(base + 1), sampler: link(8), sigmas: link(9), latent_image: link(base, 1) }, `${clip.id} Sage Spectrum20 sample`);
  workflow[String(base + 4)] = node("VAEDecode", { samples: link(base + 3), vae: link(3) }, `${clip.id} decode`);
  workflow[String(base + 5)] = node("CreateVideo", { images: link(base + 4), fps: 24, bit_depth: 8 }, `${clip.id} model video`);
  workflow[String(base + 6)] = node("SaveVideo", { video: link(base + 5), filename_prefix: `${outputPrefix}/MODEL_${clip.id}`, format: "auto", codec: "auto" }, `Save ${clip.id}`);
});

const submission = {
  prompt: workflow,
  client_id: "prism-h3-mv-cutaways-sage-spectrum20-480p-20260821",
  extra_data: { prism_h3_test: {
    title: "Full 22-second MV edit with mouth-hidden cutaways for silence over 1.8 seconds",
    route: "opening_insert_then_three_vocal_only_shots_with_two_mid_cutaways_and_ending_insert",
    width: 864, height: 480, fps: 24, steps: 20, sampler: "res_multistep", scheduler: "simple",
    sigmaShift: "12/3", sage: true, spectrum: true, turbo: false, staticFillFrames: 0,
    longSilenceThresholdSeconds: 1.8,
    detectedSilenceSeconds: [[0.325964, 2.028912], [6.404331, 8.621950], [12.285510, 14.910045], [20.097098, 21.959116]],
    framePlan: [49, 105, 53, 88, 63, 124, 50],
    targetFinalFrames: 532,
    clips,
  } },
};

fs.writeFileSync(path.join(root, "generation-submission.json"), JSON.stringify({ firstFramePath, uploadedFirstFrame, uploadedAudios, submission }, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);
fs.writeFileSync(path.join(root, "generation-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, uploadedFirstFrame, uploadedAudios }, null, 2));
console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number }));

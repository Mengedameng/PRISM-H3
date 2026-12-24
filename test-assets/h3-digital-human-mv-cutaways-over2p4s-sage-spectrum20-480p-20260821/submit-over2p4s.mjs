import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const firstFramePath = "E:/ChatGPT/minimax/test-assets/h3-digital-human-independent-cuts-sage-turbo-480p-20260821/shot-a-medium.png";
const outputPrefix = "video/digital-human-mv-cutaways-over2p4s-spectrum20-20260821";
const clips = [
  { id: "OPENING_WIDE", kind: "cutaway", requestedFrames: 56, keepFrames: 49, seed: 2026082161, style: "opening_wide" },
  { id: "SING_01_02_CONTINUOUS", kind: "sing", requestedFrames: 260, keepFrames: 246, seed: 2026082162, audioFile: "vocals-S01-S02-frame49.wav", duration: 10.8, silentGap: "00:04.363–00:06.580" },
  { id: "LONG_SILENCE_INSERT", kind: "cutaway", requestedFrames: 73, keepFrames: 63, seed: 2026082163, style: "mid_wide" },
  { id: "SING_03", kind: "sing", requestedFrames: 124, keepFrames: 124, seed: 2026082164, audioFile: "vocals-S03-frame358.wav", duration: 5.0 },
  { id: "ENDING_WIDE", kind: "cutaway", requestedFrames: 56, keepFrames: 50, seed: 2026082165, style: "ending_wide" },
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
  const detail = {
    opening_wide: "A medium-wide studio portrait shows her from the left rear three-quarter view, framed from mid-thigh upward with generous gray studio space around her. She looks slightly away from camera and slowly settles the navy coat at her side. Her mouth is not readable. The camera holds a calm static medium-wide shot.",
    mid_wide: "A medium-wide side-back shot places her in the left third of the neutral gray studio, showing her navy coat silhouette, bob haircut, and quiet posture. She turns her shoulders slightly farther away from camera and rests one hand on the coat seam. Her face is mostly hidden and her mouth is not readable. The camera makes one subtle slow lateral move of small amplitude.",
    ending_wide: "A wide rear three-quarter studio shot shows her navy coat and short black bob as she takes two unhurried steps away into the gray space. Her head remains turned away from camera, leaving no readable mouth. The camera remains still as she becomes slightly smaller in frame.",
  };
  return `subject_definitions:
<Subject 1> is the same adult East Asian woman in <Picture 1>, with a short black bob, navy coat, cream knit top, and natural proportions.
<Picture 1> is the visual identity and wardrobe reference; it is not the target shot composition.

summary:
[reference generation] A deliberate medium or wide music-video insert shot using <Picture 1> for the woman's identity and wardrobe, with no readable lip performance.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain her short black hair, navy coat, cream knit clothing, and natural proportions.
<Picture 1> (identity and wardrobe reference): partially_preserved - preserve identity and clothing while changing to the requested medium or wide composition.

detailed_description:
Realistic contemporary studio music-video photography, soft neutral light, clean gray background, natural fabric texture, and restrained motion.
[Shot 1] ${detail[style]} This is one continuous insert shot with no frontal singing portrait, no speaking, no singing, no cut, and no sudden reframing.

overall_soundscape:
No voice, dialogue, singing, narration, or sound effect is generated.

non_diegetic_music:
None in the model-conditioning track. The original song will be restored after generation.`;
}

function singPrompt(clip) {
  const gap = clip.silentGap ? ` Between ${clip.silentGap}, <Audio 1> has a genuine instrumental interval with no human vocal; her lips rest naturally and she does not form syllables.` : "";
  return `subject_definitions:
<Subject 1> is the woman in <Picture 1>, preserving the same face, short black hair, navy coat, cream knit top, and centered eye-level chest-up framing.
<Picture 1> is the exact first frame and composition of this independent singing shot.
<Audio 1> is a separated Mandarin lead-vocal track beginning at the first audible vocal frame, with no instrumental accompaniment and no silent lead-in.

summary:
[keyframe completion + audio reference] A continuous fixed-camera chest-up singing shot. The woman follows only the audible vocal performance in <Audio 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - keep the same identity, clothing, scale, framing, and unobstructed lips.
<Picture 1> ([Shot 1] first frame): fully_preserved - keep the same chest-up composition and neutral studio background.
<Audio 1>: reference - follow its vocal onset, Mandarin syllable rhythm, consonant closures, vowels, held notes, breaths, and final vocal offset.

detailed_description:
[Shot 1] The shot begins exactly from <Picture 1>. At the first frame, <Subject 1> immediately begins restrained direct-to-camera singing in sync with the already-audible voice in <Audio 1>. Her mouth follows audible Mandarin syllables and held notes without exaggerated jaw motion.${gap} Her gaze and head remain steady. The camera stays locked in the same eye-level chest-up composition with no cut, zoom, push-in, or reframing. When the referenced vocal phrase reaches its final audible phonation, her articulation stops promptly.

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

await json("/free", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ unload_models: true, free_memory: true }) });

const uploadSubfolder = "h3-digital-human-mv-cutaways-over2p4s-spectrum20-20260821";
const uploadedFirstFrame = await upload(firstFramePath, uploadSubfolder);
const uploadedAudios = {};
for (const clip of clips.filter((item) => item.kind === "sing")) uploadedAudios[clip.id] = await upload(path.join(root, clip.audioFile), uploadSubfolder);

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
  "11": node("LoadImage", { image: uploadedFirstFrame }, "Shared identity reference and singing first frame"),
};
let audioId = 12;
const audioNodes = {};
for (const clip of clips.filter((item) => item.kind === "sing")) { audioNodes[clip.id] = audioId; workflow[String(audioId)] = node("LoadAudio", { audio: uploadedAudios[clip.id] }, `${clip.id} vocal condition`); audioId += 1; }

clips.forEach((clip, index) => {
  const base = 30 + index * 10;
  if (clip.kind === "cutaway") {
    workflow[String(base)] = node("MiniMaxH3ReferenceToVideo", { clip: link(2), vae: link(3), audio_vae: link(4), prompt: cutawayPrompt(clip.style), width: 864, height: 480, length: clip.requestedFrames, ref_image_size: "match", "ref_images.ref_image_0": link(11) }, `${clip.id} medium/wide mouth-unreadable insert`);
  } else {
    workflow[String(base)] = node("H3ContinuousAudioStartI2VV13", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(audioNodes[clip.id]), audio_start_frame: 0, prompt: singPrompt(clip), width: 864, height: 480, duration: clip.duration, first_frame: link(11) }, `${clip.id} vocal-only I2VA`);
  }
  workflow[String(base + 1)] = node("BasicGuider", { model: link(7), conditioning: link(base) }, `${clip.id} guider`);
  workflow[String(base + 2)] = node("RandomNoise", { noise_seed: clip.seed }, `${clip.id} seed`);
  workflow[String(base + 3)] = node("SamplerCustomAdvanced", { noise: link(base + 2), guider: link(base + 1), sampler: link(8), sigmas: link(9), latent_image: link(base, 1) }, `${clip.id} Sage Spectrum20 sample`);
  workflow[String(base + 4)] = node("VAEDecode", { samples: link(base + 3), vae: link(3) }, `${clip.id} decode`);
  workflow[String(base + 5)] = node("CreateVideo", { images: link(base + 4), fps: 24, bit_depth: 8 }, `${clip.id} model video`);
  workflow[String(base + 6)] = node("SaveVideo", { video: link(base + 5), filename_prefix: `${outputPrefix}/MODEL_${clip.id}`, format: "auto", codec: "auto" }, `Save ${clip.id}`);
});

const submission = { prompt: workflow, client_id: "prism-h3-mv-cutaways-over2p4s-spectrum20-480p-20260821", extra_data: { prism_h3_test: { title: "Full MV test with automatic silence inserts strictly over 2.4 seconds", route: "opening_wide_then_continuous_s01_s02_then_one_long_silence_insert_then_s03_then_ending_wide", width: 864, height: 480, fps: 24, steps: 20, sampler: "res_multistep", scheduler: "simple", sigmaShift: "12/3", sage: true, spectrum: true, turbo: false, staticFillFrames: 0, longSilenceThresholdSeconds: 2.4, detectedSilenceSeconds: [[0.325964, 2.028912], [6.404331, 8.621950], [12.285510, 14.910045], [20.097098, 21.959116]], framePlan: [49, 246, 63, 124, 50], targetFinalFrames: 532, clips } } };

fs.writeFileSync(path.join(root, "generation-submission.json"), JSON.stringify({ firstFramePath, uploadedFirstFrame, uploadedAudios, submission }, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);
fs.writeFileSync(path.join(root, "generation-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, uploadedFirstFrame, uploadedAudios }, null, 2));
console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number }));

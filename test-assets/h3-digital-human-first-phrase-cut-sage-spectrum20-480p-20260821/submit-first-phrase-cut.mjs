import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const priorAssets = "E:/ChatGPT/minimax/test-assets/h3-digital-human-independent-cuts-sage-turbo-480p-20260821";
const firstFramePath = path.join(priorAssets, "shot-a-medium.png");
const phraseAudioPath = path.join(root, "S01-vocals-frame49-155.wav");
const outputPrefix = "video/digital-human-first-phrase-cut-spectrum20-20260821";

const clips = [
  { id: "IDLE_INTRO", kind: "idle", requestedFrames: 56, keepFrames: 49, seed: 2026082141 },
  { id: "SING_S01", kind: "sing", requestedFrames: 107, keepFrames: 105, seed: 2026082142 },
  { id: "IDLE_OUTRO", kind: "idle", requestedFrames: 56, keepFrames: 53, seed: 2026082143 },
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

function idlePrompt() {
  return `For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] Live-action realistic studio portrait. The same woman from <Picture 1> keeps the same short black hair, navy coat, cream knit top, neutral gray background, centered eye-level chest-up framing, and calm direct gaze. She is not speaking or singing. Her lips rest naturally closed while she breathes gently and blinks once; only tiny natural head and shoulder motion occurs. The camera remains static with no cut, zoom, push-in, or reframing.

overall_soundscape: Quiet natural breathing only. No voice, dialogue, singing, or speech-like sound.

non_diegetic_music: N/A`;
}

function singPrompt() {
  return `subject_definitions:
<Subject 1> is the woman in <Picture 1>, preserving the same face, short black hair, navy coat, cream knit top, and centered chest-up framing.
<Picture 1> is the exact first frame and composition of this independent singing shot.
<Audio 1> is the separated Mandarin lead-vocal phrase beginning at its first audible vocal frame, with no instrumental accompaniment and no silent lead-in.

summary:
[keyframe completion + audio reference] A single fixed-camera chest-up singing shot. The woman follows only the vocal performance in <Audio 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - keep the same identity, clothing, scale, framing, and unobstructed lips.
<Picture 1> ([Shot 1] first frame): fully_preserved - keep the same chest-up composition and neutral studio background.
<Audio 1>: reference - follow its vocal onset, syllable rhythm, consonant closures, vowels, held notes, breaths, and final vocal offset.

detailed_description:
[Shot 1] The shot begins exactly from <Picture 1>. At the first frame, <Subject 1> immediately begins restrained direct-to-camera singing in sync with the already-audible voice in <Audio 1>. Her mouth follows the audible Mandarin syllables and held notes without exaggerated jaw motion. When the vocal phrase ends, her articulation stops promptly. Her gaze and head remain steady. The camera stays locked in the same eye-level chest-up composition with no cut, zoom, push-in, or reframing.

overall_soundscape:
Only <Audio 1> controls the visible vocal performance. No additional voice, dialogue, narration, ambience, or sound effect is added.

non_diegetic_music:
None in the model-conditioning track. The continuous original song will be restored after generation.`;
}

for (const filePath of [firstFramePath, phraseAudioPath]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}

const queue = await json("/queue");
if (queue.queue_running?.length || queue.queue_pending?.length) throw new Error("ComfyUI queue is not empty; refusing duplicate submission");
const info = await json("/object_info");
for (const name of ["MiniMaxH3ImageToVideo", "H3ContinuousAudioStartI2VV13", "MiniMaxH3SigmaShift", "MiniMaxH3MemoryEfficientSageAttentionPatch", "SpectrumApplyMiniMaxH3", "KSamplerSelect", "SamplerCustomAdvanced", "VAEDecode", "CreateVideo", "SaveVideo", "LoadAudio", "LoadImage"]) {
  if (!info[name]) throw new Error(`Missing required node: ${name}`);
}

await json("/free", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ unload_models: true, free_memory: true }),
});

const uploadSubfolder = "h3-digital-human-first-phrase-cut-spectrum20-20260821";
const uploadedAudio = await upload(phraseAudioPath, uploadSubfolder);
const uploadedFirstFrame = await upload(firstFramePath, uploadSubfolder);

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
  "10": node("LoadAudio", { audio: uploadedAudio }, "S01 vocal phrase with no silent lead-in"),
  "11": node("LoadImage", { image: uploadedFirstFrame }, "Shared chest-up first frame"),
};

clips.forEach((clip, index) => {
  const base = 20 + index * 10;
  if (clip.kind === "idle") {
    workflow[String(base)] = node("MiniMaxH3ImageToVideo", {
      clip: link(2), vae: link(3), prompt: idlePrompt(), width: 864, height: 480,
      length: clip.requestedFrames, first_frame: link(11),
    }, `${clip.id} dynamic I2VA without audio`);
  } else {
    workflow[String(base)] = node("H3ContinuousAudioStartI2VV13", {
      clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(10), audio_start_frame: 0,
      prompt: singPrompt(), width: 864, height: 480, duration: 4.25, first_frame: link(11),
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
  client_id: "prism-h3-first-phrase-cut-sage-spectrum20-480p-20260821",
  extra_data: { prism_h3_test: {
    title: "First vocal phrase with independent dynamic idle cuts",
    route: "idle_i2va_then_vocal_only_i2va_then_idle_i2va",
    width: 864, height: 480, fps: 24, steps: 20, sampler: "res_multistep", scheduler: "simple",
    sigmaShift: "12/3", sage: true, spectrum: true, turbo: false, staticFillFrames: 0,
    sourceBoundaries: { vocalOnsetSeconds: 2.028912, vocalOffsetSeconds: 6.404331 },
    frameBoundaries: { introFrames: 49, singerFrames: 105, outroFrames: 53, totalFrames: 207 },
    clips,
  } },
};

fs.writeFileSync(path.join(root, "generation-submission.json"), JSON.stringify({ firstFramePath, phraseAudioPath, uploadedFirstFrame, uploadedAudio, submission }, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);
fs.writeFileSync(path.join(root, "generation-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, uploadedFirstFrame, uploadedAudio }, null, 2));
console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number }));

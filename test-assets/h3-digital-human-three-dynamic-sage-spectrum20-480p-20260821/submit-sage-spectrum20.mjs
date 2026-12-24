import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const priorAssets = "E:/ChatGPT/minimax/test-assets/h3-digital-human-independent-cuts-sage-turbo-480p-20260821";
const firstFramePath = path.join(priorAssets, "shot-a-medium.png");
const audioPath = "E:/AI/ComfyUI-H3/ComfyUI/input/h3-digital-human/silence-aware-newperson-20260821/vocals-gated-silence-aware.wav";
const segments = [
  { id: "S01", sourceStartFrame: 0, sourceEndFrame: 180, audioStartFrame: 85, requestedSeconds: 8, finalFrames: 180, seed: 2026082131, closed: "00:00.000-00:02.030 and 00:06.404-00:07.500", singing: "00:02.030-00:06.404" },
  { id: "S02", sourceStartFrame: 180, sourceEndFrame: 327, audioStartFrame: 265, requestedSeconds: 7, finalFrames: 147, seed: 2026082132, closed: "00:00.000-00:01.122 and 00:04.786-00:06.125", singing: "00:01.122-00:04.786" },
  { id: "S03", sourceStartFrame: 327, sourceEndFrame: 532, audioStartFrame: 412, requestedSeconds: 9, finalFrames: 205, seed: 2026082133, closed: "00:00.000-00:01.285 and 00:06.472-00:08.333", singing: "00:01.285-00:06.472 and only if a voice is audible after 00:08.333" },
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

function segmentPrompt(segment) {
  return `subject_definitions:
<Subject 1> is the woman in <Picture 1>, preserving the same face, short black hair, navy coat, cream knit top, and chest-up framing.
<Picture 1> is the exact first frame and composition for this segment.
<Audio 1> is the separated Mandarin lead-vocal stem for this segment.

summary:
[keyframe completion + audio reference] A fixed-camera chest-up singing shot. The woman sings only when a voice is audible in <Audio 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - keep the same identity, clothing, scale, and framing.
<Picture 1> ([Shot 1] first frame): fully_preserved - keep the same chest-up composition.
<Audio 1>: reference - follow its vocal timing and silence.

detailed_description:
[Shot 1] Fixed eye-level chest-up shot with no cut, zoom, or reframing. During ${segment.closed}, her lips stay naturally closed while she breathes and blinks. During ${segment.singing}, she sings in sync with <Audio 1>. Mouth motion starts at the audible voice onset and stops when the voice stops.

overall_soundscape:
Only <Audio 1> controls the mouth performance.

non_diegetic_music:
None. The complete original song will be restored after generation.`;
}

for (const filePath of [firstFramePath, audioPath]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}

const queue = await json("/queue");
if (queue.queue_running?.length || queue.queue_pending?.length) throw new Error("ComfyUI queue is not empty; refusing duplicate submission");
const info = await json("/object_info");
for (const name of ["H3ContinuousAudioStartI2VV13", "MiniMaxH3SigmaShift", "MiniMaxH3MemoryEfficientSageAttentionPatch", "SpectrumApplyMiniMaxH3", "KSamplerSelect", "SamplerCustomAdvanced", "VAEDecode", "CreateVideo", "SaveVideo", "LoadAudio", "LoadImage"]) {
  if (!info[name]) throw new Error(`Missing required node: ${name}`);
}

await json("/free", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ unload_models: true, free_memory: true }),
});

const uploadSubfolder = "h3-digital-human-three-dynamic-sage-spectrum20-480p-20260821";
const uploadedAudio = await upload(audioPath, uploadSubfolder);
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
  "10": node("LoadAudio", { audio: uploadedAudio }, "Silence-gated separated vocal stem"),
  "11": node("LoadImage", { image: uploadedFirstFrame }, "Shared chest-up first frame for all segments"),
};

segments.forEach((segment, index) => {
  const base = 20 + index * 10;
  workflow[String(base)] = node("H3ContinuousAudioStartI2VV13", {
    clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(10), audio_start_frame: segment.audioStartFrame,
    prompt: segmentPrompt(segment), width: 864, height: 480, duration: segment.requestedSeconds, first_frame: link(11),
  }, `${segment.id} shared-frame independent audio start`);
  workflow[String(base + 1)] = node("BasicGuider", { model: link(7), conditioning: link(base) }, `${segment.id} guider`);
  workflow[String(base + 2)] = node("RandomNoise", { noise_seed: segment.seed }, `${segment.id} seed`);
  workflow[String(base + 3)] = node("SamplerCustomAdvanced", { noise: link(base + 2), guider: link(base + 1), sampler: link(8), sigmas: link(9), latent_image: link(base, 1) }, `${segment.id} Sage Spectrum20 sample`);
  workflow[String(base + 4)] = node("VAEDecode", { samples: link(base + 3), vae: link(3) }, `${segment.id} decode`);
  workflow[String(base + 5)] = node("CreateVideo", { images: link(base + 4), fps: 24, bit_depth: 8 }, `${segment.id} model video`);
  workflow[String(base + 6)] = node("SaveVideo", { video: link(base + 5), filename_prefix: `video/digital-human-three-dynamic-spectrum20-20260821/MODEL_${segment.id}_SageSpectrum20`, format: "auto", codec: "auto" }, `Save ${segment.id}`);
});

const submission = {
  prompt: workflow,
  client_id: "prism-h3-three-dynamic-sage-spectrum20-480p-20260821",
  extra_data: { prism_h3_test: {
    title: "Three shared-frame dynamic segments Sage Spectrum 20 steps",
    route: "three_independent_full_dynamic_segments_shared_first_frame",
    width: 864, height: 480, fps: 24, steps: 20, sampler: "res_multistep", scheduler: "simple",
    sigmaShift: "12/3", sage: true, spectrum: true, turbo: false, staticFillFrames: 0,
    naturalCutFrames: [180, 327], targetFinalFrames: 532,
    segments,
  } },
};

fs.writeFileSync(path.join(root, "generation-submission.json"), JSON.stringify({ firstFramePath, audioPath, uploadedFirstFrame, uploadedAudio, submission }, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);
fs.writeFileSync(path.join(root, "generation-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, uploadedFirstFrame, uploadedAudio }, null, 2));
console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number }));

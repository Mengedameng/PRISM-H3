import fs from "node:fs";
import path from "node:path";

const assetDir = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const title = "H3 Ref2VA 单人普通话对口型最小验证 20260818";
const seed = 2026081801;
const imagePath = path.join(assetDir, "cc0-confident-eye-contact.jpg");
const audioPath = path.join(assetDir, "public-domain-chinese-dialogue-5s.wav");
const prompt = `subject_definitions:
<Subject 1> is the woman in <Picture 1>, a single adult woman with dark curly hair, a burgundy sleeveless top, and a clear frontal three-quarter face with her lips fully visible.
<Picture 1> is the opening composition anchor for the target video, framing <Subject 1> in a close, chest-up portrait against a softly lit indoor background.
<Audio 1> is a 5.166667-second Mandarin Chinese dialogue track. It is the exact final spoken-audio track and controls the timing, rhythm, pauses, jaw movement, and lip closure of <Subject 1> (S1).

summary:
[keyframe completion + audio reuse] The target is a single, static chest-up talking-head shot of <Subject 1>. It begins from <Picture 1>, preserves her face, hairstyle, clothing, and indoor setting, and uses <Audio 1> as the complete final dialogue track. Her visible speech performance follows the complete audio timeline with precise mouth timing.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain her recognizable face, dark curly hair, burgundy sleeveless top, and calm direct gaze.
<Picture 1> ([Shot 1] first frame): fully_preserved - retain the close chest-up composition, soft indoor light, and stable framing.
<Audio 1>: fully_copy - the complete 5.166667-second source track is reused 1:1 as the final audio track.

detailed_description:
The target video is a realistic, natural-light talking-head portrait with stable identity and restrained documentary realism.
[Shot 1] The shot begins exactly from <Picture 1>. <Subject 1> (S1) remains chest-up in the same close three-quarter framing, with her full mouth clearly visible and in focus. She looks toward the camera with a relaxed, attentive expression. From the first audible syllable of <Audio 1>, she visibly speaks the complete Mandarin Chinese dialogue carried by <Audio 1>. Her lip opening, lip closure, jaw movement, cheeks, breathing pauses, and subtle facial emphasis match the exact onset, rhythm, and ending of the spoken audio. She keeps natural eye contact, makes only tiny conversational head motions, and does not turn away, cover her mouth, sing, laugh, or introduce a second speaker. Her mouth closes naturally as <Audio 1> ends, then she holds a calm neutral expression through the final frame. The camera is locked off with no cut, zoom, reframing, or scene change.

overall_soundscape:
Only the directly reused Mandarin dialogue from <Audio 1> is audible. No room ambience, sound effects, narration, crowd noise, or additional voices.

non_diegetic_music:
N/A`;

async function request(pathname, init = undefined) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

async function upload(filePath, contentType) {
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: contentType }), path.basename(filePath));
  form.append("type", "input");
  form.append("subfolder", "h3-lipsync-20260818");
  form.append("overwrite", "true");
  const result = await (await request("/upload/image", { method: "POST", body: form })).json();
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function link(node, output = 0) {
  return [String(node), output];
}

for (const filePath of [imagePath, audioPath]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}
const queue = await (await request("/queue")).json();
if (queue.queue_running?.length || queue.queue_pending?.length) throw new Error("ComfyUI queue is not empty; refusing to submit");
const [image, audio] = await Promise.all([upload(imagePath, "image/jpeg"), upload(audioPath, "audio/wav")]);
const workflow = {
  "2": { inputs: { prompt, width: 864, height: 480, length: 124, clip: link(8), vae: link(9), audio_vae: link(10), ref_image_size: "match", "ref_images.ref_image_0": link(18), "ref_audios.ref_audio_0": link(60) }, class_type: "MiniMaxH3ReferenceToVideo", _meta: { title } },
  "3": { inputs: { noise_seed: seed }, class_type: "RandomNoise" },
  "4": { inputs: { scheduler: "beta", steps: 20, denoise: 1, model: link(6) }, class_type: "BasicScheduler" },
  "5": { inputs: { unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors", weight_dtype: "default" }, class_type: "UNETLoader" },
  "6": { inputs: { model: link(5) }, class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch" },
  "8": { inputs: { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" }, class_type: "CLIPLoader" },
  "9": { inputs: { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, class_type: "VAELoader" },
  "10": { inputs: { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, class_type: "VAELoader" },
  "11": { inputs: { model: link(6), conditioning: link(2) }, class_type: "BasicGuider" },
  "12": { inputs: { sampler_name: "res_multistep" }, class_type: "KSamplerSelect" },
  "13": { inputs: { noise: link(3), guider: link(11), sampler: link(12), sigmas: link(4), latent_image: link(2, 1) }, class_type: "SamplerCustomAdvanced" },
  "14": { inputs: { samples: link(13), vae: link(9) }, class_type: "VAEDecode" },
  "15": { inputs: { samples: link(13), vae: link(10) }, class_type: "VAEDecodeAudio" },
  "16": { inputs: { fps: 24, bit_depth: 8, images: link(14), audio: link(15) }, class_type: "CreateVideo" },
  "17": { inputs: { filename_prefix: "video/H3_LIPSYNC_REF2VA_STANDARD20_480P_20260818", format: "auto", codec: "auto", video: link(16) }, class_type: "SaveVideo" },
  "18": { inputs: { image }, class_type: "LoadImage" },
  "60": { inputs: { audio }, class_type: "LoadAudio" },
};
const submission = { startedAt: new Date().toISOString(), title, seed, prompt, inputs: { imagePath, audioPath, uploadedImage: image, uploadedAudio: audio }, parameters: { mode: "reference", width: 864, height: 480, frames: 124, fps: 24, seconds: 124 / 24, steps: 20, scheduler: "beta", sampler: "res_multistep", sage: true, turbo: false, spectrum: false }, workflow };
const submissionPath = path.join(assetDir, "submission.json");
fs.writeFileSync(submissionPath, JSON.stringify(submission, null, 2));
const result = await (await request("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: workflow, client_id: "codex-h3-lipsync-ref2va-20260818", extra_data: { h3_local_console: { title, operation: "generate", mode: "reference", target_seconds: 124 / 24, actual_frames: 124, steps: 20, seed, sampler: "res_multistep", scheduler: "beta", sage: true, spectrum: false, turbo: false, rtx_upscale: false, reference_images: 1, reference_audios: 1, ref_image_size: "match" } } }) })).json();
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);
fs.writeFileSync(submissionPath, JSON.stringify({ ...submission, promptId: result.prompt_id, queueNumber: result.number, submittedAt: new Date().toISOString() }, null, 2));
console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number, submissionPath }));

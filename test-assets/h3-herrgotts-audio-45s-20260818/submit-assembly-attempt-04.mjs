import { writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ""));
const port = "http://127.0.0.1:8197";

function link(id, output = 0) { return [String(id), output]; }
function node(class_type, inputs, title) { return { class_type, inputs, _meta: { title } }; }

async function json(url, init) {
  const response = await fetch(`${port}${url}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error || `${url} failed with ${response.status}`);
  return body;
}

const queue = await json("/queue");
if (queue.queue_running.length || queue.queue_pending.length) {
  throw new Error("8197 queue is not empty; do not submit assembly over an existing task");
}
const info = await json("/object_info");
for (const name of ["VAELoader", "H3ContinuousStitchSavedChainV11"]) {
  if (!info[name]) throw new Error(`missing required node: ${name}`);
}

const workflow = {
  "1": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "2": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "3": node("H3ContinuousStitchSavedChainV11", {
    video_vae: link(1),
    audio_vae: link(2),
    latent_prefix: "h3_continuous/audio_lipsync_45s_20260818/clip",
    first_clip: 1,
    last_clip: 3,
    filename_prefix: "video/audio_lipsync_45s_20260818/FINAL_Herrgotts_Audio_Lipsync",
    video_crossfade_frames: 4,
    audio_crossfade_ms: 15,
    luminance_match: false,
    luminance_fade_frames: 16,
    max_luminance_correction_percent: 10,
    crf: 18,
    max_safe_tail_bridge_frames: 2,
  }, "Assemble 3-segment audio-conditioned Herrgotts chain"),
};

const submission = {
  prompt: workflow,
  client_id: "prism-h3-audio-lipsync-lab-assembly",
  extra_data: { prism_h3_test: { chain_id: "audio_lipsync_45s_20260818", clips: [1, 2, 3], assembly_attempt: 4 } },
};
await writeFile(path.join(root, "assembly-submission-attempt-04.json"), JSON.stringify(submission, null, 2));
const result = await json("/prompt", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(submission),
});
await writeFile(path.join(root, "assembly-run-attempt-04.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result }, null, 2));
console.log(JSON.stringify(result));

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
if (queue.queue_running.length || queue.queue_pending.length) throw new Error("8197 queue is not empty; refusing assembly submission");
const workflow = {
  "1": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "2": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "3": node("H3ContinuousStitchSavedChainV11", {
    video_vae: link(1), audio_vae: link(2),
    latent_prefix: "h3_continuous/chinese_pop_lipsync_vocalstem_preroll4_turbo6_3x8s_20260820/clip",
    first_clip: 2, last_clip: 4,
    filename_prefix: "video/chinese_pop_lipsync_vocalstem_preroll4_turbo6_3x8s_20260820/FINAL_Herrgotts_Chinese_Pop_VocalStem_PrERoll4_Turbo6_3x8s",
    video_crossfade_frames: 4, audio_crossfade_ms: 15,
    luminance_match: false, luminance_fade_frames: 16,
    max_luminance_correction_percent: 10, crf: 18,
    max_safe_tail_bridge_frames: 2,
    allow_missing_handover_manual_tail: true,
    missing_handover_manual_tail_frames: 0,
  }, "Discard hidden clip 1 and assemble visible clips 2-4"),
};
const submission = { prompt: workflow, client_id: "prism-h3-chinese-pop-lipsync-vocalstem-preroll4-turbo6-3x8s-assembly", extra_data: { prism_h3_test: { chain_id: "chinese_pop_lipsync_vocalstem_preroll4_turbo6_3x8s_20260820", hidden_clip: 1, visible_clips: [2, 3, 4], visible_clip_2_saved_head_metadata: 0, allow_missing_handover_manual_tail: true, missing_handover_manual_tail_frames: 0 } } };
await writeFile(path.join(root, "assembly-submission.json"), JSON.stringify(submission, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
await writeFile(path.join(root, "assembly-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result }, null, 2));
console.log(JSON.stringify(result));

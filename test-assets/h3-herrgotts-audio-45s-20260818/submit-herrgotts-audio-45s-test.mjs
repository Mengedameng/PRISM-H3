import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ""));
const port = "http://127.0.0.1:8197";
const source = "E:/ChatGPT/minimax/test-assets/h3-music-avatar-2min-20260818";
const chainId = "audio_lipsync_45s_20260818";

function link(id, output = 0) { return [String(id), output]; }
function node(class_type, inputs, title) { return { class_type, inputs, _meta: { title } }; }

async function json(url, init) {
  const response = await fetch(`${port}${url}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error || `${url} failed with ${response.status}`);
  return body;
}

async function upload(file) {
  const bytes = await readFile(file);
  const data = new FormData();
  data.append("image", new Blob([bytes]), path.basename(file));
  data.append("type", "input");
  data.append("subfolder", "h3-audio-lipsync-test");
  data.append("overwrite", "true");
  const result = await json("/upload/image", { method: "POST", body: data });
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function prompt(label) {
  return `subject_definitions:
<Subject 1> is the same young adult woman shown in the supplied keyframes, with her face, hairstyle, wardrobe, seated posture, and warm cafe environment retained.
<Audio 1> is the supplied vocal music reference. It provides the exact sung timing and phonetic rhythm that drive the visible mouth performance.

summary:
[keyframe completion + audio reference] A single continuous music-performance shot preserves <Subject 1> between the supplied opening and ending keyframes. Her lip articulation, jaw motion, breathing, and subtle facial performance follow the sung vocal timing in <Audio 1>.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain identity, cafe setting, lighting, and seated performance framing.
<Audio 1>: reference - use its vocal timing and phrasing as the lip-sync driver; do not replace it with unrelated speech or a new song.

detailed_description:
Naturalistic warm cafe music-video style, stable medium close-up, restrained camera drift.
[Shot 1] <Subject 1> begins from the supplied opening keyframe and remains seated in the same cafe. She performs directly to <Audio 1>: every sung syllable is matched by plausible visible lip closure, mouth opening, jaw travel, cheek tension, and breaths; consonant closures occur at the vocal rhythm and held notes use sustained open-vowel mouth shapes. Her eyes remain engaged, with small head nods and shoulders moving to the beat. Preserve continuous face identity and the cafe background. The shot resolves at the supplied ending keyframe without a cut.

overall_soundscape:
No independent dialogue or narration; the generation follows only the timing reference in <Audio 1>.

non_diegetic_music:
The supplied <Audio 1> is the music reference and vocal timing source.`;
}

const queue = await json("/queue");
if (queue.queue_running.length || queue.queue_pending.length) throw new Error("8197 queue is not empty; do not submit over an existing lab task");
const info = await json("/object_info");
for (const name of ["H3ContinuousAudioStartV12", "H3ContinuousAudioContinueV12", "H3ContinuousAnalyzeHandoverV11", "H3ContinuousSaveLatent", "LoadAudio"]) {
  if (!info[name]) throw new Error(`missing required node: ${name}`);
}

const [audio, first, last1, last2, last3] = await Promise.all([
  upload(path.join(source, "cc0-twinkle-2min.wav")),
  upload(path.join(source, "segment-01-first-frame.png")),
  upload(path.join(source, "segment-01-last-frame.png")),
  upload(path.join(source, "segment-02-last-frame.png")),
  upload(path.join(source, "segment-03-last-frame.png")),
]);

const workflow = {
  "1": node("UNETLoader", { unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors", weight_dtype: "default" }, "H3 Ref2VA diffusion model"),
  "2": node("CLIPLoader", { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" }, "H3 text encoder"),
  "3": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "4": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "5": node("MiniMaxH3SigmaShift", { model: link(1), shift_video: 12, shift_audio: 3 }, "H3 audio/video sigma shift"),
  "6": node("KSamplerSelect", { sampler_name: "res_multistep" }, "Sampler"),
  "7": node("BasicScheduler", { model: link(5), scheduler: "simple", steps: 20, denoise: 1 }, "20-step scheduler"),
  "8": node("LoadAudio", { audio }, "Full source song"),
  "9": node("LoadImage", { image: first }, "Opening keyframe"),
  "10": node("LoadImage", { image: last1 }, "Segment 1 ending keyframe"),
  "11": node("LoadImage", { image: last2 }, "Segment 2 ending keyframe"),
  "12": node("LoadImage", { image: last3 }, "Segment 3 ending keyframe"),
  "20": node("H3ContinuousAudioStartV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), audio_start_frame: 0, prompt: prompt("S01"), width: 864, height: 480, duration: 15, first_frame: link(9), last_frame: link(10), ref_image_size: "match" }, "S01 audio-conditioned Herrgotts start"),
  "21": node("BasicGuider", { model: link(5), conditioning: link(20) }, "S01 guider"),
  "22": node("RandomNoise", { noise_seed: 2026081801 }, "S01 seed"),
  "23": node("SamplerCustomAdvanced", { noise: link(22), guider: link(21), sampler: link(6), sigmas: link(7), latent_image: link(20, 1) }, "S01 sampler"),
  "24": node("VAEDecode", { samples: link(23), vae: link(3) }, "S01 decode"),
  "25": node("H3ContinuousAnalyzeHandoverV11", { images: link(24), preset: "Balanced", analysis_window: 72, freeze_hold: 8, safety_margin: 3, context_frames: "22", analysis_size: 192, final_mean_diff_threshold: 0.012, final_active_pixel_threshold: 0.025, max_final_active_area_percent: 3, transition_mean_diff_threshold: 0.002, transition_active_pixel_threshold: 0.01, max_transition_active_area_percent: 1, min_static_transition_percent: 70, max_consecutive_motion_outliers: 2, final_reference_frames: 15, min_final_match_percent: 75, max_consecutive_final_outliers: 3, safety_mode: "fixed" }, "S01 handover analysis"),
  "26": node("H3ContinuousSaveLatent", { latent: link(23), handover: link(25), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 1 }, "Save S01 latent"),
  "30": node("H3ContinuousAudioContinueV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), previous_audio_source_start_frame: link(20, 2), previous_latent: link(23), handover: link(25), prompt: prompt("S02"), width: 864, height: 480, duration: 15, context_frames: "22", handover_mode: "auto", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 34, last_frame: link(11), ref_image_size: "match" }, "S02 audio-conditioned continuation"),
  "31": node("BasicGuider", { model: link(5), conditioning: link(30) }, "S02 guider"),
  "32": node("RandomNoise", { noise_seed: 2026081802 }, "S02 seed"),
  "33": node("SamplerCustomAdvanced", { noise: link(32), guider: link(31), sampler: link(6), sigmas: link(7), latent_image: link(30, 1) }, "S02 sampler"),
  "34": node("VAEDecode", { samples: link(33), vae: link(3) }, "S02 decode"),
  "35": node("H3ContinuousAnalyzeHandoverV11", { images: link(34), preset: "Balanced", analysis_window: 72, freeze_hold: 8, safety_margin: 3, context_frames: "22", analysis_size: 192, final_mean_diff_threshold: 0.012, final_active_pixel_threshold: 0.025, max_final_active_area_percent: 3, transition_mean_diff_threshold: 0.002, transition_active_pixel_threshold: 0.01, max_transition_active_area_percent: 1, min_static_transition_percent: 70, max_consecutive_motion_outliers: 2, final_reference_frames: 15, min_final_match_percent: 75, max_consecutive_final_outliers: 3, safety_mode: "fixed" }, "S02 handover analysis"),
  "36": node("H3ContinuousSaveLatent", { latent: link(33), handover: link(35), head_context_frames: link(30, 2), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 2 }, "Save S02 latent"),
  "40": node("H3ContinuousAudioContinueV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), previous_audio_source_start_frame: link(30, 5), previous_latent: link(33), handover: link(35), prompt: prompt("S03"), width: 864, height: 480, duration: 15, context_frames: "22", handover_mode: "auto", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 34, last_frame: link(12), ref_image_size: "match" }, "S03 audio-conditioned continuation"),
  "41": node("BasicGuider", { model: link(5), conditioning: link(40) }, "S03 guider"),
  "42": node("RandomNoise", { noise_seed: 2026081803 }, "S03 seed"),
  "43": node("SamplerCustomAdvanced", { noise: link(42), guider: link(41), sampler: link(6), sigmas: link(7), latent_image: link(40, 1) }, "S03 sampler"),
  "44": node("VAEDecode", { samples: link(43), vae: link(3) }, "S03 decode"),
  "45": node("H3ContinuousAnalyzeHandoverV11", { images: link(44), preset: "Balanced", analysis_window: 72, freeze_hold: 8, safety_margin: 3, context_frames: "22", analysis_size: 192, final_mean_diff_threshold: 0.012, final_active_pixel_threshold: 0.025, max_final_active_area_percent: 3, transition_mean_diff_threshold: 0.002, transition_active_pixel_threshold: 0.01, max_transition_active_area_percent: 1, min_static_transition_percent: 70, max_consecutive_motion_outliers: 2, final_reference_frames: 15, min_final_match_percent: 75, max_consecutive_final_outliers: 3, safety_mode: "fixed" }, "S03 handover analysis"),
  "46": node("H3ContinuousSaveLatent", { latent: link(43), handover: link(45), head_context_frames: link(40, 2), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 3 }, "Save S03 latent"),
};

const submission = { prompt: workflow, client_id: "prism-h3-audio-lipsync-lab", extra_data: { prism_h3_test: { chain_id: chainId, source_audio: audio, segments: 3, requested_seconds_per_segment: 15, audio_conditioned: true, audio_timeline_connected: true } } };
await writeFile(path.join(root, "submission-attempt-04.json"), JSON.stringify(submission, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
await writeFile(path.join(root, "run-attempt-04.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, source: { audio, first, last1, last2, last3 } }, null, 2));
console.log(JSON.stringify(result));

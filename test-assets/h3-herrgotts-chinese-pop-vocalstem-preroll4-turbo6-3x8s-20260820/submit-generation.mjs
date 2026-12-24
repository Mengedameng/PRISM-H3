import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ""));
const port = "http://127.0.0.1:8197";
const firstFramePath = "E:/ChatGPT/minimax/test-assets/h3-music-avatar-2min-20260818/segment-01-first-frame.png";
const audioPath = path.join(root, "stems", "htdemucs", "model-audio-with-preroll", "vocals.wav");
const chainId = "chinese_pop_lipsync_vocalstem_preroll4_turbo6_3x8s_20260820";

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
  data.append("subfolder", "h3-chinese-pop-lipsync-vocalstem-preroll4-turbo6-3x8s");
  data.append("overwrite", "true");
  const result = await json("/upload/image", { method: "POST", body: data });
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function prompt(segment) {
  return `subject_definitions:
<Subject 1> is the same adult woman shown in the supplied opening frame: dark curly hair, warm brown skin, burgundy sleeveless top, seated at the outdoor cafe, with her recognizable face, jaw, and lips clearly visible.
<Audio 1> is the separated Mandarin Chinese lead-vocal stem for segment ${segment}. Only audible human phonation, syllable onsets, consonants, vowels, pauses, and breaths drive the visible mouth performance; accompaniment and instrumental rhythm are absent from this conditioning track.

summary:
[first-frame image-to-video + audio reference] Segment ${segment} is part of one uninterrupted realistic Mandarin music-video close-up. <Subject 1> remains the only visible singer. She sings only during audible vocal phrases in the exact time window of <Audio 1> and rests her mouth during vocal silence. There is no target ending frame.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain facial identity, curly hairstyle, skin tone, burgundy top, seated posture, cafe composition, and unobstructed lips.
<Audio 1>: reference - use only the separated Mandarin lead-vocal onset, syllable boundaries, held vowels, consonant closures, pauses, and breathing as the direct lip-performance driver; silence must not be interpreted as singing.

detailed_description:
Naturalistic outdoor cafe music-video portrait in warm early-evening light, stable eye-level chest-up framing, shallow depth of field, no cut, no zoom, and no reframing.
[Shot 1] <Subject 1> faces the camera and sings only while the lead voice is audibly phonating in <Audio 1>. Every audible Chinese syllable produces a corresponding visible articulation: bilabial consonants close both lips, rounded vowels visibly round the lips, open vowels sustain an appropriate jaw opening, and consonant-to-vowel transitions change promptly. Whenever <Audio 1> contains no audible lyric or sustained vocal, her articulation stops promptly and her lips return to a relaxed closed or nearly closed resting position; she does not silently mouth the instrumental rhythm. Breaths may create minimal natural jaw and cheek motion without forming syllables. Preserve restrained eye movement and tiny natural head motion; no hand or prop blocks the mouth. Do not force a frozen endpoint.

overall_soundscape:
No independent dialogue, narration, cafe ambience, sound effects, or additional voice. Follow only <Audio 1>.

non_diegetic_music:
None in the model-conditioning track. The full song mix will be restored only after video generation.`;
}

const queue = await json("/queue");
if (queue.queue_running.length || queue.queue_pending.length) throw new Error("8197 queue is not empty; refusing duplicate submission");
const info = await json("/object_info");
for (const name of ["H3ContinuousAudioStartI2VV13", "H3ContinuousAudioContinueV12", "H3ContinuousSaveLatent", "MiniMaxH3TurboLoRA", "MiniMaxH3TurboSampler", "LoadAudio"]) {
  if (!info[name]) throw new Error(`missing required node: ${name}`);
}

const [audio, first] = await Promise.all([upload(audioPath), upload(firstFramePath)]);
const workflow = {
  "1": node("UNETLoader", { unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors", weight_dtype: "default" }, "H3 Ref2VA diffusion model"),
  "2": node("CLIPLoader", { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" }, "H3 text encoder"),
  "3": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "4": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "5": node("MiniMaxH3TurboLoRA", { model: link(1), lora_name: "minimax_h3_turbo_v4_step600_ema.safetensors", strength: 1, low_vram: false }, "Turbo v4 step600 LoRA"),
  "6": node("MiniMaxH3TurboSampler", {}, "Turbo sampler"),
  "7": node("BasicScheduler", { model: link(5), scheduler: "simple", steps: 6, denoise: 1 }, "Turbo 6-step scheduler"),
  "8": node("LoadAudio", { audio }, "Separated Mandarin lead-vocal stem"),
  "9": node("LoadImage", { image: first }, "Only opening frame anchor"),

  "20": node("H3ContinuousAudioStartI2VV13", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), audio_start_frame: 0, prompt: prompt("pre-roll"), width: 864, height: 480, duration: 4, first_frame: link(9) }, "Hidden pre-roll requested 4s / actual 107f"),
  "21": node("BasicGuider", { model: link(5), conditioning: link(20) }, "Pre-roll guider"),
  "22": node("RandomNoise", { noise_seed: 2026082020 }, "Pre-roll seed"),
  "23": node("SamplerCustomAdvanced", { noise: link(22), guider: link(21), sampler: link(6), sigmas: link(7), latent_image: link(20, 1) }, "Pre-roll Turbo6 sampler"),
  "24": node("H3ContinuousSaveLatent", { latent: link(23), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 1 }, "Save hidden pre-roll latent"),

  "30": node("H3ContinuousAudioContinueV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), previous_audio_source_start_frame: link(20, 2), previous_latent: link(23), prompt: prompt(1), width: 864, height: 480, duration: 8, context_frames: "22", handover_mode: "manual", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 0, ref_image_size: "match" }, "Visible S01 8s continuation after pre-roll"),
  "31": node("BasicGuider", { model: link(5), conditioning: link(30) }, "Visible S01 guider"),
  "32": node("RandomNoise", { noise_seed: 2026082021 }, "Visible S01 seed"),
  "33": node("SamplerCustomAdvanced", { noise: link(32), guider: link(31), sampler: link(6), sigmas: link(7), latent_image: link(30, 1) }, "Visible S01 Turbo6 sampler"),
  "34": node("H3ContinuousSaveLatent", { latent: link(33), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 2 }, "Save visible S01 with head metadata forced to 0"),

  "40": node("H3ContinuousAudioContinueV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), previous_audio_source_start_frame: link(30, 5), previous_latent: link(33), prompt: prompt(2), width: 864, height: 480, duration: 8, context_frames: "22", handover_mode: "manual", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 0, ref_image_size: "match" }, "Visible S02 8s continuation"),
  "41": node("BasicGuider", { model: link(5), conditioning: link(40) }, "Visible S02 guider"),
  "42": node("RandomNoise", { noise_seed: 2026082022 }, "Visible S02 seed"),
  "43": node("SamplerCustomAdvanced", { noise: link(42), guider: link(41), sampler: link(6), sigmas: link(7), latent_image: link(40, 1) }, "Visible S02 Turbo6 sampler"),
  "44": node("H3ContinuousSaveLatent", { latent: link(43), head_context_frames: link(40, 2), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 3 }, "Save visible S02 latent"),

  "50": node("H3ContinuousAudioContinueV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), previous_audio_source_start_frame: link(40, 5), previous_latent: link(43), prompt: prompt(3), width: 864, height: 480, duration: 8, context_frames: "22", handover_mode: "manual", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 0, ref_image_size: "match" }, "Visible S03 8s continuation"),
  "51": node("BasicGuider", { model: link(5), conditioning: link(50) }, "Visible S03 guider"),
  "52": node("RandomNoise", { noise_seed: 2026082023 }, "Visible S03 seed"),
  "53": node("SamplerCustomAdvanced", { noise: link(52), guider: link(51), sampler: link(6), sigmas: link(7), latent_image: link(50, 1) }, "Visible S03 Turbo6 sampler"),
  "54": node("H3ContinuousSaveLatent", { latent: link(53), head_context_frames: link(50, 2), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 4 }, "Save visible S03 latent"),
};

const submission = {
  prompt: workflow,
  client_id: "prism-h3-chinese-pop-lipsync-vocalstem-preroll4-turbo6-3x8s",
  extra_data: { prism_h3_test: { chain_id: chainId, source: "Adeline Yeo (HP) - 心跳的声音, Demucs htdemucs lead-vocal stem starts at original 14.458333s; visible target starts at 18.000000s", audio_conditioning: "separated_vocal_stem", full_mix_for_final_review_only: true, silence_policy: "relaxed closed or nearly closed lips; no instrumental mouthing", generated_segments: 4, hidden_preroll_requested_seconds: 4, hidden_preroll_actual_frames: 107, visible_segments: 3, requested_seconds_per_visible_segment: 8, actual_frames_per_visible_segment: 192, first_visible_audio_source_frame: 85, acceleration: "Turbo v4 step600", steps: 6, turbo_low_vram: false, sage: false, spectrum: false, first_frame_anchor_on_hidden_preroll: true, end_frame_anchors: false, handover_mode: "manual", manual_tail_frames: 0, context_frames: 22, visible_first_saved_head_metadata: 0 } },
};
await writeFile(path.join(root, "generation-submission.json"), JSON.stringify(submission, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
await writeFile(path.join(root, "generation-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, uploads: { audio, first } }, null, 2));
console.log(JSON.stringify(result));

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ""));
const port = "http://127.0.0.1:8197";
const source = "E:/ChatGPT/minimax/test-assets/h3-music-avatar-2min-20260818";
const chainId = "audio_lipsync_10s_5s_no_end_anchor_20260820";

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
  data.append("subfolder", "h3-audio-lipsync-5s-ab");
  data.append("overwrite", "true");
  const result = await json("/upload/image", { method: "POST", body: data });
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function prompt(segment) {
  return `subject_definitions:
<Subject 1> is the same adult woman shown in the supplied opening frame: dark curly hair, warm brown skin, burgundy sleeveless top, seated at the outdoor cafe, with her recognizable face and lips clearly visible.
<Audio 1> is the supplied a-cappella performance of the public-domain English song "Twinkle, Twinkle, Little Star." Its exact vocal timing, phonemes, melody, rhythm, pauses, and breaths drive the visible singing performance.

summary:
[first-frame image-to-video + audio reference] Segment ${segment} is part of one uninterrupted realistic music-video close-up. <Subject 1> remains the only singer and visibly performs the exact portion of <Audio 1> supplied to this segment. There is no target ending frame.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain face identity, hairstyle, skin tone, burgundy top, seated posture, cafe composition, and unobstructed lips.
<Audio 1>: reference - use its vocal timing and phonetic rhythm as the direct lip-performance driver.

detailed_description:
Naturalistic outdoor cafe music-video portrait in warm early-evening light, stable eye-level chest-up framing, shallow depth of field, no cut and no reframing.
[Shot 1] <Subject 1> continuously sings to <Audio 1>. Each audible syllable produces a corresponding visible mouth shape: bilabial consonants close both lips, open vowels create sustained jaw opening, consonant transitions change promptly at the vocal rhythm, and breath pauses let the lips settle naturally. Keep the face toward camera, lips sharp and unobstructed, with restrained eye movement, tiny beat-matched head motion, and no large gesture. Do not force the performance toward a frozen endpoint; motion remains natural through the end of this generated segment.

overall_soundscape:
No independent dialogue, narration, ambience, or additional voice. Follow only <Audio 1>.

non_diegetic_music:
<Audio 1> is the sole music and vocal timing reference.`;
}

await mkdir(root, { recursive: true });
const queue = await json("/queue");
if (queue.queue_running.length || queue.queue_pending.length) throw new Error("8197 queue is not empty; refusing duplicate submission");
const info = await json("/object_info");
for (const name of ["H3ContinuousAudioStartI2VV13", "H3ContinuousAudioContinueV12", "H3ContinuousSaveLatent", "LoadAudio"]) {
  if (!info[name]) throw new Error(`missing required node: ${name}`);
}

const [audio, first] = await Promise.all([
  upload(path.join(source, "cc0-twinkle-2min.wav")),
  upload(path.join(source, "segment-01-first-frame.png")),
]);

const workflow = {
  "1": node("UNETLoader", { unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors", weight_dtype: "default" }, "H3 Ref2VA diffusion model"),
  "2": node("CLIPLoader", { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" }, "H3 text encoder"),
  "3": node("VAELoader", { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, "H3 video VAE"),
  "4": node("VAELoader", { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, "H3 audio VAE"),
  "5": node("MiniMaxH3SigmaShift", { model: link(1), shift_video: 12, shift_audio: 3 }, "H3 sigma shift"),
  "6": node("KSamplerSelect", { sampler_name: "res_multistep" }, "Sampler"),
  "7": node("BasicScheduler", { model: link(5), scheduler: "simple", steps: 20, denoise: 1 }, "Native 20-step scheduler"),
  "8": node("LoadAudio", { audio }, "Source song"),
  "9": node("LoadImage", { image: first }, "Only opening frame anchor"),

  "20": node("H3ContinuousAudioStartI2VV13", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), audio_start_frame: 0, prompt: prompt(1), width: 864, height: 480, duration: 5, first_frame: link(9) }, "S01 5s first-frame-only audio start"),
  "21": node("BasicGuider", { model: link(5), conditioning: link(20) }, "S01 guider"),
  "22": node("RandomNoise", { noise_seed: 2026081802 }, "S01 seed"),
  "23": node("SamplerCustomAdvanced", { noise: link(22), guider: link(21), sampler: link(6), sigmas: link(7), latent_image: link(20, 1) }, "S01 sampler"),
  "24": node("H3ContinuousSaveLatent", { latent: link(23), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 1 }, "Save S01 latent"),

  "30": node("H3ContinuousAudioContinueV12", { clip: link(2), vae: link(3), audio_vae: link(4), reference_audio: link(8), previous_audio_source_start_frame: link(20, 2), previous_latent: link(23), prompt: prompt(2), width: 864, height: 480, duration: 5, context_frames: "22", handover_mode: "manual", alignment_mode: "phase_aligned_extended", manual_landing_tail_frames: 0, ref_image_size: "match" }, "S02 5s Herrgotts continuation without end anchor"),
  "31": node("BasicGuider", { model: link(5), conditioning: link(30) }, "S02 guider"),
  "32": node("RandomNoise", { noise_seed: 2026081803 }, "S02 seed"),
  "33": node("SamplerCustomAdvanced", { noise: link(32), guider: link(31), sampler: link(6), sigmas: link(7), latent_image: link(30, 1) }, "S02 sampler"),
  "34": node("H3ContinuousSaveLatent", { latent: link(33), head_context_frames: link(30, 2), filename_prefix: `h3_continuous/${chainId}/clip`, clip_index: 2 }, "Save S02 latent"),
};

const submission = {
  prompt: workflow,
  client_id: "prism-h3-audio-lipsync-5s-ab",
  extra_data: { prism_h3_test: { chain_id: chainId, segments: 2, requested_seconds_per_segment: 5, actual_frames_per_segment: 124, steps: 20, sage: false, turbo: false, spectrum: false, first_frame_anchor: true, end_frame_anchors: false, handover_mode: "manual", manual_tail_frames: 0, context_frames: 22 } },
};
await writeFile(path.join(root, "generation-submission.json"), JSON.stringify(submission, null, 2));
const result = await json("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission) });
await writeFile(path.join(root, "generation-run.json"), JSON.stringify({ submittedAt: new Date().toISOString(), ...result, uploads: { audio, first } }, null, 2));
console.log(JSON.stringify(result));

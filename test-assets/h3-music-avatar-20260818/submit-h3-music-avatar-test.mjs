import fs from "node:fs";
import path from "node:path";

const assetDir = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const title = "H3 Ref2VA 人物图+场景图+演唱音频数字人最小验证 20260818";
const seed = 2026081802;
const personPath = path.join(assetDir, "cc0-person-portrait.jpg");
const scenePath = path.join(assetDir, "cc0-cafe-scene.jpg");
const audioPath = path.join(assetDir, "cc0-twinkle-singing-5s.wav");
const prompt = `subject_definitions:
<Subject 1> is the adult woman in <Picture 1>, with dark curly hair, warm brown skin, a burgundy sleeveless top, and a recognizable face with her lips clearly visible.
<Subject 2> is the small outdoor café terrace in <Picture 2>, with red folding chairs, small tables, pale building walls, and a cobblestone pedestrian lane.
<Audio 1> is a 5.170-second a-cappella sung excerpt of the public-domain English song "Twinkle, Twinkle, Little Star." It is the exact final vocal-music track and supplies the vocal timing, melody, rhythm, pauses, and song ending for <Subject 1>.

summary:
[reference generation + audio reuse] Create one realistic 5.170-second music-video shot that places <Subject 1> in <Subject 2>. Preserve the woman's identity and the café-terrace setting while she performs as the visible singer of the directly reused <Audio 1>. The shot is a stable medium close-up designed to evaluate singing mouth motion against the source vocal audio.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain her recognizable facial identity, dark curls, warm brown skin, burgundy top, and clearly visible lips.
<Subject 2> (appears in [Shot 1]): partially_preserved - retain the red chairs, tables, pale walls, and cobblestone terrace as the believable outdoor café setting behind her.
<Audio 1>: fully_copy - the complete 5.170-second vocal-music excerpt is reused 1:1 as the target video's complete final audio track.

detailed_description:
The target video is a realistic intimate outdoor music-video portrait in clear early-evening natural light, with soft warm café reflections and shallow depth of field.
[Shot 1] <Subject 1> is seated upright at the nearest small café table within <Subject 2>, centered in a stable chest-up three-quarter view. Red folding chairs and a small flower vase remain softly visible behind her. Her face, especially her lips and jaw, stays sharp and unobstructed. From the first vocal onset of <Audio 1>, she visibly sings the exact vocal line carried by the reused song, including the opening lyric <d>[English] Twinkle, twinkle, little star.</d> Her mouth shapes, lip closures, jaw openings, cheek movement, breath pauses, and gentle head timing follow the vocal onset, syllable rhythm, held notes, and phrasing in <Audio 1>. She performs naturally and softly: relaxed eyes, a slight warm smile, small rhythmic shoulder movement, and one subtle hand gesture near her chest without covering her mouth. She never speaks a different line, never turns away, and never becomes a second singer. As the short sung excerpt resolves, her lips settle closed naturally and she holds the final calm expression. The camera remains locked at eye level with no cuts, zooms, reframing, or scene changes.

overall_soundscape:
Only the directly reused vocal-music track <Audio 1> is audible. No café chatter, traffic, room ambience, sound effects, narration, or additional voices.

non_diegetic_music:
<Audio 1> is directly reused as the complete audience-only vocal-music track; do not add any other music layer.`;

async function request(pathname, init = undefined) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

async function upload(filePath, contentType) {
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: contentType }), path.basename(filePath));
  form.append("type", "input");
  form.append("subfolder", "h3-music-avatar-20260818");
  form.append("overwrite", "true");
  const result = await (await request("/upload/image", { method: "POST", body: form })).json();
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function link(node, output = 0) { return [String(node), output]; }

for (const filePath of [personPath, scenePath, audioPath]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}
const queue = await (await request("/queue")).json();
if (queue.queue_running?.length || queue.queue_pending?.length) throw new Error("ComfyUI queue is not empty; refusing to submit");
const [person, scene, audio] = await Promise.all([
  upload(personPath, "image/jpeg"),
  upload(scenePath, "image/jpeg"),
  upload(audioPath, "audio/wav"),
]);
const workflow = {
  "2": { inputs: { prompt, width: 864, height: 480, length: 124, clip: link(8), vae: link(9), audio_vae: link(10), ref_image_size: "match", "ref_images.ref_image_0": link(18), "ref_images.ref_image_1": link(19), "ref_audios.ref_audio_0": link(60) }, class_type: "MiniMaxH3ReferenceToVideo", _meta: { title } },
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
  "17": { inputs: { filename_prefix: "video/H3_MUSIC_AVATAR_REF2VA_STANDARD20_480P_20260818", format: "auto", codec: "auto", video: link(16) }, class_type: "SaveVideo" },
  "18": { inputs: { image: person }, class_type: "LoadImage" },
  "19": { inputs: { image: scene }, class_type: "LoadImage" },
  "60": { inputs: { audio }, class_type: "LoadAudio" },
};
const submission = { startedAt: new Date().toISOString(), title, seed, prompt, inputs: { personPath, scenePath, audioPath, uploadedPerson: person, uploadedScene: scene, uploadedAudio: audio }, parameters: { mode: "reference", width: 864, height: 480, frames: 124, fps: 24, seconds: 124 / 24, steps: 20, scheduler: "beta", sampler: "res_multistep", sage: true, turbo: false, spectrum: false, referenceImages: 2, referenceAudios: 1 }, workflow };
const submissionPath = path.join(assetDir, "submission.json");
fs.writeFileSync(submissionPath, JSON.stringify(submission, null, 2));
const result = await (await request("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: workflow, client_id: "codex-h3-music-avatar-ref2va-20260818", extra_data: { h3_local_console: { title, operation: "generate", mode: "reference", target_seconds: 124 / 24, actual_frames: 124, steps: 20, seed, sampler: "res_multistep", scheduler: "beta", sage: true, spectrum: false, turbo: false, rtx_upscale: false, reference_images: 2, reference_audios: 1, ref_image_size: "match" } } }) })).json();
if (!result.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(result)}`);
fs.writeFileSync(submissionPath, JSON.stringify({ ...submission, promptId: result.prompt_id, queueNumber: result.number, submittedAt: new Date().toISOString() }, null, 2));
console.log(JSON.stringify({ promptId: result.prompt_id, queueNumber: result.number, submissionPath }));

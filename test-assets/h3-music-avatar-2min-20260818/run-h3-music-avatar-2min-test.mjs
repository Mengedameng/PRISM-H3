import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const assetDir = import.meta.dirname;
const comfyUrl = "http://127.0.0.1:8188";
const outputRoot = "E:\\AI\\ComfyUI-H3\\ComfyUI\\output\\video";
const inputSubfolder = "h3-music-avatar-2min-20260818";
const title = "H3 Ref2VA 两分钟音乐数字人串行验证 20260818";
const baseSeed = 2026081810;
const segmentFrames = [362, 362, 362, 362, 362, 362, 362, 345];
const segmentDurations = segmentFrames.map((frames) => frames / 24);
const personPath = path.join(assetDir, "cc0-person-portrait.jpg");
const scenePath = path.join(assetDir, "cc0-cafe-scene.jpg");
const fullAudioPath = path.join(assetDir, "cc0-twinkle-2min.wav");
const runPath = path.join(assetDir, "run.json");

function writeRun(run) {
  fs.writeFileSync(runPath, JSON.stringify(run, null, 2));
}

function appendEvent(run, kind, data = {}) {
  run.events.push({ at: new Date().toISOString(), kind, ...data });
  writeRun(run);
}

async function request(pathname, init = undefined) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

async function upload(filePath, contentType) {
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: contentType }), path.basename(filePath));
  form.append("type", "input");
  form.append("subfolder", inputSubfolder);
  form.append("overwrite", "true");
  const result = await (await request("/upload/image", { method: "POST", body: form })).json();
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function link(node, output = 0) { return [String(node), output]; }

function promptFor(segmentIndex, startSeconds, durationSeconds, useContinuityAnchor) {
  const anchorDefinition = useContinuityAnchor
    ? "\n<Picture 3> is the exact final frame of the immediately preceding generated segment and is the opening continuity anchor for this segment."
    : "";
  const anchorRetention = useContinuityAnchor
    ? "\n<Picture 3> ([Shot 1] first frame): fully_preserved - begin from the prior final-frame identity, framing, expression, wardrobe, and café layout before continuing forward."
    : "";
  const opening = useContinuityAnchor
    ? "The shot begins exactly from <Picture 3>, preserving the prior segment's final facial state, composition, and café layout."
    : "The shot begins with <Subject 1> seated at the nearest café table within <Subject 2>, centered in a stable chest-up three-quarter view.";
  return `subject_definitions:
<Subject 1> is the adult woman in <Picture 1>, with dark curly hair, warm brown skin, a burgundy sleeveless top, and a recognizable face with lips fully visible.
<Subject 2> is the outdoor café terrace in <Picture 2>, with red folding chairs, small tables, pale building walls, and a cobblestone pedestrian lane.${anchorDefinition}
<Audio 1> is the directly reused ${durationSeconds.toFixed(6)}-second vocal-music excerpt covering source time ${startSeconds.toFixed(6)} to ${(startSeconds + durationSeconds).toFixed(6)} seconds. It supplies the exact singing onset, phrasing, pauses, held notes, rhythm, and ending for <Subject 1>.

summary:
[${useContinuityAnchor ? "keyframe completion + " : ""}reference generation + audio reuse] Generate segment ${segmentIndex + 1} of a continuous two-minute outdoor music-video portrait. Preserve <Subject 1> and <Subject 2>; reuse <Audio 1> as the complete final audio for this segment. The picture is locked to a stable medium close-up so the visible singing performance can be judged against the directly reused source song.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain the same recognizable face, dark curls, warm brown skin, burgundy top, and unobstructed lips.
<Subject 2> (appears in [Shot 1]): fully_preserved - retain the same red chairs, tables, pale walls, and cobblestone café terrace.${anchorRetention}
<Audio 1>: fully_copy - reuse the complete segment source audio 1:1 as the final audio track.

detailed_description:
The target video is a realistic intimate outdoor music-video portrait in clear early-evening light, with warm café reflections, natural skin texture, and shallow depth of field.
[Shot 1] ${opening} <Subject 1> remains seated upright, face and lips in sharp focus, while the red chairs and small tables remain softly visible behind her. From the first vocal onset of <Audio 1>, she visibly sings every vocal event carried by that exact segment. Her lip openings, lip closures, jaw movement, cheek movement, breaths, pauses, phrase timing, and held-note mouth shapes closely follow the onset, rhythm, and ending of the reused audio. Her performance stays restrained and continuous across the segment: relaxed attentive eyes, a subtle warm smile when appropriate to the melody, tiny rhythmic shoulder movement, and occasional low hand gestures that never cover her mouth. She does not speak any different line, turn away, introduce another singer, change clothing, or change location. At the segment end, her final expression and pose settle naturally into a stable frame suitable to anchor the next segment. The camera stays locked at eye level with no cuts, zooms, reframing, or scene changes.

overall_soundscape:
Only the directly reused vocal-music track <Audio 1> is audible. No café chatter, traffic, sound effects, narration, or additional voices.

non_diegetic_music:
<Audio 1> is directly reused as the complete audience-only vocal-music track; do not add any other music layer.`;
}

function workflowFor(prompt, frames, person, scene, audio, anchor) {
  const referenceInputs = {
    "ref_images.ref_image_0": link(18),
    "ref_images.ref_image_1": link(19),
    "ref_audios.ref_audio_0": link(60),
  };
  const workflow = {
    "2": { inputs: { prompt, width: 864, height: 480, length: frames, clip: link(8), vae: link(9), audio_vae: link(10), ref_image_size: "match", ...referenceInputs }, class_type: "MiniMaxH3ReferenceToVideo", _meta: { title } },
    "3": { inputs: { noise_seed: baseSeed }, class_type: "RandomNoise" },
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
    "17": { inputs: { filename_prefix: `video/H3_MUSIC_AVATAR_2MIN_REF2VA_SEGMENT_${String(frames).padStart(3, "0")}_${String(Date.now())}`, format: "auto", codec: "auto", video: link(16) }, class_type: "SaveVideo" },
    "18": { inputs: { image: person }, class_type: "LoadImage" },
    "19": { inputs: { image: scene }, class_type: "LoadImage" },
    "60": { inputs: { audio }, class_type: "LoadAudio" },
  };
  if (anchor) {
    workflow["20"] = { inputs: { image: anchor }, class_type: "LoadImage" };
    workflow["2"].inputs["ref_images.ref_image_2"] = link(20);
  }
  return workflow;
}

async function waitForHistory(promptId) {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const history = await (await request(`/history/${promptId}`)).json();
    if (history[promptId]) return history[promptId];
  }
}

function runFfmpeg(args) {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
}

const shouldResume = process.argv.includes("--resume");
const freshRun = {
  title,
  startedAt: new Date().toISOString(),
  strategy: "8 serial Ref2VA segments; previous output final frame is a continuity anchor from segment 2 onward; no automatic retry",
  parameters: { width: 864, height: 480, fps: 24, steps: 20, scheduler: "beta", sampler: "res_multistep", sage: true, turbo: false, spectrum: false, totalFrames: segmentFrames.reduce((sum, value) => sum + value, 0), totalSeconds: segmentDurations.reduce((sum, value) => sum + value, 0), frames: segmentFrames },
  events: [],
  segments: [],
};
const run = shouldResume ? JSON.parse(fs.readFileSync(runPath, "utf8")) : freshRun;
if (!shouldResume) writeRun(run);

for (const filePath of [personPath, scenePath, fullAudioPath, ...segmentFrames.map((_, index) => path.join(assetDir, `audio-segment-${String(index + 1).padStart(2, "0")}.wav`))]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}
const queue = await (await request("/queue")).json();
if (queue.queue_running?.length || queue.queue_pending?.length) throw new Error("ComfyUI queue is not empty; refusing to start the 2-minute chain");
const person = await upload(personPath, "image/jpeg");
const scene = await upload(scenePath, "image/jpeg");
if (!shouldResume) appendEvent(run, "inputs_uploaded", { person, scene });

let anchor = null;
let startSeconds = 0;
let startIndex = 0;
if (shouldResume) {
  if (run.segments.length !== 1 || !run.segments[0]?.promptId) {
    throw new Error("Resume expects exactly one submitted first segment with a recorded prompt ID");
  }
  const first = run.segments[0];
  const firstVideo = path.join(assetDir, "segment-01-native.mp4");
  const firstFrame = path.join(assetDir, "segment-01-last-frame.png");
  if (!fs.existsSync(firstVideo)) throw new Error(`Cannot resume: missing completed first segment ${firstVideo}`);
  if (!fs.existsSync(firstFrame)) {
    runFfmpeg(["-i", firstVideo, "-vf", `select=eq(n\\,${segmentFrames[0] - 1})`, "-vsync", "0", "-frames:v", "1", firstFrame]);
  }
  if (!fs.existsSync(firstFrame)) throw new Error(`Cannot resume: final frame was not created ${firstFrame}`);
  anchor = await upload(firstFrame, "image/png");
  first.status = "success";
  first.completedAt ??= new Date().toISOString();
  first.output = { videoPath: firstVideo, framePath: firstFrame, uploadedAnchor: anchor, recoveredFromPromptId: first.promptId };
  appendEvent(run, "segment_recovered_after_frame_extract_fix", { segment: 1, promptId: first.promptId, videoPath: firstVideo, framePath: firstFrame });
  startIndex = 1;
  startSeconds = segmentDurations[0];
}
for (let index = startIndex; index < segmentFrames.length; index += 1) {
  const frames = segmentFrames[index];
  const durationSeconds = segmentDurations[index];
  const audioPath = path.join(assetDir, `audio-segment-${String(index + 1).padStart(2, "0")}.wav`);
  const audio = await upload(audioPath, "audio/wav");
  const prompt = promptFor(index, startSeconds, durationSeconds, Boolean(anchor));
  const workflow = workflowFor(prompt, frames, person, scene, audio, anchor);
  workflow["3"].inputs.noise_seed = baseSeed + index;
  const segment = { index: index + 1, startSeconds, durationSeconds, frames, seed: baseSeed + index, prompt, inputAudio: audio, continuityAnchor: anchor, submittedAt: new Date().toISOString() };
  run.segments.push(segment);
  writeRun(run);
  const response = await (await request("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: workflow, client_id: `codex-h3-music-avatar-2min-20260818-segment-${index + 1}`, extra_data: { h3_local_console: { title: `${title} 第${index + 1}/8段`, operation: "generate", mode: "reference", target_seconds: durationSeconds, actual_frames: frames, steps: 20, seed: baseSeed + index, sampler: "res_multistep", scheduler: "beta", sage: true, spectrum: false, turbo: false, rtx_upscale: false, reference_images: anchor ? 3 : 2, reference_audios: 1, ref_image_size: "match", long_music_test: true, segment_index: index + 1, segment_total: 8 } } }) })).json();
  if (!response.prompt_id) throw new Error(`Segment ${index + 1} submission failed: ${JSON.stringify(response)}`);
  segment.promptId = response.prompt_id;
  segment.queueNumber = response.number;
  appendEvent(run, "segment_submitted", { segment: index + 1, promptId: response.prompt_id, queueNumber: response.number });
  const history = await waitForHistory(response.prompt_id);
  segment.completedAt = new Date().toISOString();
  segment.status = history.status?.status_str;
  segment.history = history.status;
  if (history.status?.status_str !== "success") {
    appendEvent(run, "segment_failed", { segment: index + 1, promptId: response.prompt_id, status: history.status?.status_str });
    throw new Error(`Segment ${index + 1} finished without success: ${history.status?.status_str}`);
  }
  const output = history.outputs?.["17"]?.images?.[0];
  if (!output?.filename) throw new Error(`Segment ${index + 1} has no SaveVideo result`);
  const source = path.join(outputRoot, output.filename);
  for (let attempt = 0; !fs.existsSync(source) && attempt < 12; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 2500));
  if (!fs.existsSync(source)) throw new Error(`Segment ${index + 1} output is missing: ${source}`);
  const videoPath = path.join(assetDir, `segment-${String(index + 1).padStart(2, "0")}-native.mp4`);
  const framePath = path.join(assetDir, `segment-${String(index + 1).padStart(2, "0")}-last-frame.png`);
  fs.copyFileSync(source, videoPath);
  runFfmpeg(["-i", videoPath, "-vf", `select=eq(n\\,${frames - 1})`, "-vsync", "0", "-frames:v", "1", framePath]);
  anchor = await upload(framePath, "image/png");
  segment.output = { ...output, source, videoPath, framePath, uploadedAnchor: anchor };
  appendEvent(run, "segment_success", { segment: index + 1, promptId: response.prompt_id, videoPath, framePath });
  console.log(JSON.stringify({ event: "segment_success", segment: index + 1, promptId: response.prompt_id, videoPath }));
  startSeconds += durationSeconds;
}

const concatListPath = path.join(assetDir, "concat-list.txt");
fs.writeFileSync(concatListPath, run.segments.map((segment) => `file '${segment.output.videoPath.replaceAll("'", "'\\''")}'`).join("\n") + "\n");
const visualPath = path.join(assetDir, "h3-music-avatar-2min-visual.mp4");
const finalPath = path.join(assetDir, "h3-music-avatar-2min-original-audio.mp4");
runFfmpeg(["-f", "concat", "-safe", "0", "-i", concatListPath, "-map", "0:v:0", "-c:v", "copy", "-an", visualPath]);
runFfmpeg(["-i", visualPath, "-i", fullAudioPath, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", "119.958333", finalPath]);
runFfmpeg(["-v", "error", "-i", finalPath, "-map", "0", "-f", "null", "NUL"]);
run.completedAt = new Date().toISOString();
run.outputs = { visualPath, finalPath };
appendEvent(run, "chain_success", { visualPath, finalPath });
console.log(JSON.stringify({ event: "chain_success", finalPath }));

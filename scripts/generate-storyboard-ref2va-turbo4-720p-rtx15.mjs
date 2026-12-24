import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const comfyUrl = process.env.COMFY_URL || "http://127.0.0.1:8188";
const assetDir = path.join(projectRoot, "deliverables", "storyboard-character-assets-2026-08-09");
const outputDir = path.join(assetDir, "generated-videos");

const segmentArg = process.argv.find((arg) => arg.startsWith("--segment="));
const segmentId = segmentArg?.split("=")[1];
const segments = {
  "1": {
    slug: "segment-01-money-box",
    title: "分镜样片01 旧木盒与两万元积蓄",
    promptFile: path.join(assetDir, "video-prompt-01-money-box.md"),
    seed: 2026080901,
  },
  "2": {
    slug: "segment-02-breakup-note",
    title: "分镜样片02 冬夜递出断绝纸条",
    promptFile: path.join(assetDir, "video-prompt-02-breakup-note.md"),
    seed: 2026080902,
  },
};

if (!segmentId || !segments[segmentId]) {
  throw new Error("Use --segment=1 or --segment=2");
}

const segment = segments[segmentId];
const referenceFiles = [
  path.join(assetDir, "lingxue-character-board-v2.png"),
  path.join(assetDir, "xiaofeng-character-board-v1.png"),
];

for (const filePath of [segment.promptFile, ...referenceFiles]) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing input: ${filePath}`);
}

function extractH3Prompt(markdown) {
  const match = markdown.match(/## H3 全参考提交版\s*```text\s*([\s\S]*?)\s*```/);
  if (!match) throw new Error("H3 full-reference prompt block was not found");
  return match[1].trim();
}

async function comfy(pathname, init) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

async function uploadImage(filePath) {
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: "image/png" }), path.basename(filePath));
  form.append("type", "input");
  form.append("subfolder", "storyboard-character-assets-2026-08-09");
  form.append("overwrite", "true");
  const result = await (await comfy("/upload/image", { method: "POST", body: form })).json();
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

async function requireNode(name) {
  const info = await (await comfy(`/object_info/${name}`)).json();
  if (!info[name]) throw new Error(`Required ComfyUI node is unavailable: ${name}`);
}

function link(node, output = 0) {
  return [String(node), output];
}

async function downloadMedia(media, outputPath) {
  const query = new URLSearchParams({
    filename: media.filename,
    subfolder: media.subfolder || "",
    type: media.type || "output",
  });
  const bytes = Buffer.from(await (await comfy(`/view?${query}`)).arrayBuffer());
  fs.writeFileSync(outputPath, bytes);
  return bytes.length;
}

await Promise.all([
  "MiniMaxH3ReferenceToVideo",
  "MiniMaxH3TurboLoRA",
  "MiniMaxH3TurboSampler",
  "MiniMaxH3MemoryEfficientSageAttentionPatch",
  "RTXVideoSuperResolution",
].map(requireNode));

const queue = await (await comfy("/queue")).json();
if (queue.queue_running?.length || queue.queue_pending?.length) {
  throw new Error("ComfyUI queue is not empty; refusing to submit another task");
}

const prompt = extractH3Prompt(fs.readFileSync(segment.promptFile, "utf8"));
const [lingxueStored, xiaofengStored] = await Promise.all(referenceFiles.map(uploadImage));

const workflow = {
  "2": {
    inputs: {
      prompt,
      width: 1280,
      height: 736,
      length: 124,
      clip: link(8),
      vae: link(9),
      audio_vae: link(10),
      ref_image_size: "match",
      "ref_images.ref_image_0": link(18),
      "ref_images.ref_image_1": link(19),
    },
    class_type: "MiniMaxH3ReferenceToVideo",
    _meta: { title: "H3 Ref2VA 两角色参考" },
  },
  "3": { inputs: { noise_seed: segment.seed }, class_type: "RandomNoise" },
  "4": {
    inputs: { scheduler: "beta", steps: 4, denoise: 1, model: link(6) },
    class_type: "BasicScheduler",
  },
  "5": {
    inputs: {
      unet_name: "minimax_h3_ref2va_pruned_int8_convrot.safetensors",
      weight_dtype: "default",
    },
    class_type: "UNETLoader",
  },
  "31": {
    inputs: {
      model: link(5),
      lora_name: "minimax_h3_turbo_4step_ema_ckpt850.safetensors",
      strength: 1,
      low_vram: true,
    },
    class_type: "MiniMaxH3TurboLoRA",
  },
  "6": {
    inputs: { model: link(31) },
    class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch",
  },
  "8": {
    inputs: {
      clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
      type: "minimax",
      device: "default",
    },
    class_type: "CLIPLoader",
  },
  "9": {
    inputs: { vae_name: "minimax_h3_video_vae_fp16.safetensors" },
    class_type: "VAELoader",
  },
  "10": {
    inputs: { vae_name: "minimax_h3_audio_vae_fp32.safetensors" },
    class_type: "VAELoader",
  },
  "11": {
    inputs: { model: link(6), conditioning: link(2) },
    class_type: "BasicGuider",
  },
  "12": { inputs: {}, class_type: "MiniMaxH3TurboSampler" },
  "13": {
    inputs: {
      noise: link(3),
      guider: link(11),
      sampler: link(12),
      sigmas: link(4),
      latent_image: link(2, 1),
    },
    class_type: "SamplerCustomAdvanced",
  },
  "14": { inputs: { samples: link(13), vae: link(9) }, class_type: "VAEDecode" },
  "15": { inputs: { samples: link(13), vae: link(10) }, class_type: "VAEDecodeAudio" },
  "18": { inputs: { image: lingxueStored }, class_type: "LoadImage" },
  "19": { inputs: { image: xiaofengStored }, class_type: "LoadImage" },
  "30": {
    inputs: { image: link(14), width: 1280, height: 720, x: 0, y: 8 },
    class_type: "ImageCrop",
  },
  "16": {
    inputs: { fps: 24, bit_depth: 8, images: link(30), audio: link(15) },
    class_type: "CreateVideo",
  },
  "17": {
    inputs: {
      filename_prefix: `video/${segment.slug}_REF2VA_TURBO4_720P_RAW`,
      format: "auto",
      codec: "auto",
      video: link(16),
    },
    class_type: "SaveVideo",
  },
  "32": {
    inputs: {
      images: link(30),
      resize_type: "scale by multiplier",
      "resize_type.scale": 1.5,
      quality: "ULTRA",
    },
    class_type: "RTXVideoSuperResolution",
  },
  "33": {
    inputs: { fps: 24, bit_depth: 8, images: link(32), audio: link(15) },
    class_type: "CreateVideo",
  },
  "34": {
    inputs: {
      filename_prefix: `video/${segment.slug}_REF2VA_TURBO4_720P_RTX15_ULTRA`,
      format: "auto",
      codec: "auto",
      video: link(33),
    },
    class_type: "SaveVideo",
  },
};

fs.mkdirSync(outputDir, { recursive: true });
const startedAt = new Date().toISOString();
const submissionPath = path.join(outputDir, `${segment.slug}-submission.json`);
fs.writeFileSync(submissionPath, JSON.stringify({
  startedAt,
  segment: segmentId,
  title: segment.title,
  promptFile: segment.promptFile,
  referenceFiles,
  uploadedReferences: [lingxueStored, xiaofengStored],
  parameters: {
    mode: "reference",
    sourceWidth: 1280,
    sourceHeight: 736,
    croppedWidth: 1280,
    croppedHeight: 720,
    targetSeconds: 5,
    frames: 124,
    fps: 24,
    steps: 4,
    seed: segment.seed,
    turbo: true,
    turboLowVram: true,
    sage: true,
    spectrum: false,
    rtxUpscaleScale: 1.5,
    rtxUpscaleQuality: "ULTRA",
  },
  workflow,
}, null, 2));

const submitted = await (await comfy("/prompt", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    prompt: workflow,
    client_id: `codex-${segment.slug}-ref2va-turbo4-720p-rtx15`,
    extra_data: {
      h3_local_console: {
        title: segment.title,
        mode: "reference",
        target_seconds: 5,
        actual_frames: 124,
        steps: 4,
        seed: segment.seed,
        sage: true,
        spectrum: false,
        turbo: true,
        turbo_low_vram: true,
        rtx_upscale: true,
        rtx_upscale_scale: 1.5,
        rtx_upscale_quality: "ULTRA",
        reference_images: 2,
        ref_image_size: "match",
      },
    },
  }),
})).json();

if (!submitted.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(submitted)}`);
const promptId = submitted.prompt_id;
process.stdout.write(`${JSON.stringify({ phase: "submitted", segment: segmentId, promptId, queueNumber: submitted.number, submissionPath })}\n`);

let lastStatusAt = 0;
for (;;) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const history = await (await comfy(`/history/${promptId}`)).json();
  const item = history[promptId];
  if (!item) {
    if (Date.now() - lastStatusAt >= 30000) {
      const liveQueue = await (await comfy("/queue")).json();
      process.stdout.write(`${JSON.stringify({
        phase: "running",
        segment: segmentId,
        promptId,
        queueRunning: liveQueue.queue_running?.length || 0,
        queuePending: liveQueue.queue_pending?.length || 0,
      })}\n`);
      lastStatusAt = Date.now();
    }
    continue;
  }

  const historyPath = path.join(outputDir, `${segment.slug}-history.json`);
  fs.writeFileSync(historyPath, JSON.stringify(item, null, 2));
  if (item.status?.status_str === "error") {
    throw new Error(`ComfyUI execution failed; history saved to ${historyPath}: ${JSON.stringify(item.status)}`);
  }
  if (!item.status?.completed) continue;

  const rawMedia = item.outputs?.["17"]?.images?.[0];
  const upscaledMedia = item.outputs?.["34"]?.images?.[0];
  if (!rawMedia || !upscaledMedia) {
    throw new Error(`Completed without both raw and upscaled outputs; history saved to ${historyPath}`);
  }

  const rawPath = path.join(outputDir, `${segment.slug}-ref2va-turbo4-720p-raw.mp4`);
  const upscaledPath = path.join(outputDir, `${segment.slug}-ref2va-turbo4-720p-rtx15-ultra.mp4`);
  const rawBytes = await downloadMedia(rawMedia, rawPath);
  const upscaledBytes = await downloadMedia(upscaledMedia, upscaledPath);
  process.stdout.write(`${JSON.stringify({
    phase: "complete",
    segment: segmentId,
    promptId,
    rawPath,
    rawBytes,
    upscaledPath,
    upscaledBytes,
    historyPath,
  })}\n`);
  break;
}

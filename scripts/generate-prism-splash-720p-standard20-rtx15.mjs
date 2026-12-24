import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const comfyUrl = process.env.COMFY_URL || "http://127.0.0.1:8188";
const animationDir = path.join(projectRoot, "brand", "prism-h3", "animation");
const firstFrame = path.join(animationDir, "source-frames", "PRISM-H3-splash-first-1280x736.png");
const lastFrame = path.join(animationDir, "source-frames", "PRISM-H3-splash-last-1280x736.png");
const prompt = fs.readFileSync(path.join(animationDir, "PRISM-H3-splash-prompt-zh.md"), "utf8");

async function comfy(pathname, init) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

async function uploadImage(filePath) {
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: "image/png" }), path.basename(filePath));
  form.append("type", "input");
  form.append("subfolder", "prism-h3-splash");
  form.append("overwrite", "true");
  const result = await (await comfy("/upload/image", { method: "POST", body: form })).json();
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

const queue = await (await comfy("/queue")).json();
if (queue.queue_running?.length || queue.queue_pending?.length) {
  throw new Error("ComfyUI queue is not empty; refusing to submit a duplicate task");
}

const firstStored = await uploadImage(firstFrame);
const lastStored = await uploadImage(lastFrame);
const link = (node, output = 0) => [String(node), output];

const workflow = {
  "2": {
    inputs: {
      prompt,
      width: 1280,
      height: 736,
      length: 124,
      clip: link(8),
      vae: link(9),
      first_frame: link(18),
      last_frame: link(19),
    },
    class_type: "MiniMaxH3ImageToVideo",
    _meta: { title: "PRISM H3 720P 首尾帧启动动画" },
  },
  "3": { inputs: { noise_seed: 2026080701 }, class_type: "RandomNoise" },
  "4": {
    inputs: { scheduler: "simple", steps: 20, denoise: 1, model: link(7) },
    class_type: "BasicScheduler",
  },
  "5": {
    inputs: { unet_name: "minimax_h3_fl2va_pruned_int8_convrot.safetensors", weight_dtype: "default" },
    class_type: "UNETLoader",
  },
  "6": {
    inputs: { model: link(5) },
    class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch",
  },
  "7": {
    inputs: {
      enabled: true,
      blend_weight: 0.5,
      degree: 4,
      ridge_lambda: 0.1,
      window_size: 2,
      flex_window: 0.75,
      warmup_steps: 5,
      tail_actual_steps: 1,
      max_history: 8,
      debug: false,
      history_storage: "system_ram",
      model: link(6),
    },
    class_type: "SpectrumApplyMiniMaxH3",
  },
  "8": {
    inputs: { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" },
    class_type: "CLIPLoader",
  },
  "9": { inputs: { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, class_type: "VAELoader" },
  "10": { inputs: { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, class_type: "VAELoader" },
  "11": { inputs: { model: link(7), conditioning: link(2) }, class_type: "BasicGuider" },
  "12": { inputs: { sampler_name: "res_multistep" }, class_type: "KSamplerSelect" },
  "13": {
    inputs: { noise: link(3), guider: link(11), sampler: link(12), sigmas: link(4), latent_image: link(2, 1) },
    class_type: "SamplerCustomAdvanced",
  },
  "14": { inputs: { samples: link(13), vae: link(9) }, class_type: "VAEDecode" },
  "15": { inputs: { samples: link(13), vae: link(10) }, class_type: "VAEDecodeAudio" },
  "16": { inputs: { fps: 24, bit_depth: 8, images: link(32), audio: link(15) }, class_type: "CreateVideo" },
  "17": {
    inputs: {
      filename_prefix: "video/PRISM_H3_SPLASH_STANDARD20_720P_RTX15_ULTRA",
      format: "auto",
      codec: "auto",
      video: link(16),
    },
    class_type: "SaveVideo",
  },
  "18": { inputs: { image: firstStored }, class_type: "LoadImage" },
  "19": { inputs: { image: lastStored }, class_type: "LoadImage" },
  "30": {
    inputs: { image: link(14), width: 1280, height: 720, x: 0, y: 8 },
    class_type: "ImageCrop",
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
};

const submitted = await (await comfy("/prompt", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    prompt: workflow,
    client_id: "codex-prism-h3-splash-720p-standard20-rtx15",
    extra_data: {
      h3_local_console: {
        title: "PRISM H3 SPLASH 720P STANDARD20 RTX 1.5X",
        mode: "first-last",
        target_seconds: 5,
        actual_frames: 124,
        steps: 20,
        spectrum: true,
        turbo: false,
        rtx_upscale: true,
        rtx_upscale_scale: 1.5,
        rtx_upscale_quality: "ULTRA",
      },
    },
  }),
})).json();

if (!submitted.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(submitted)}`);
const promptId = submitted.prompt_id;
process.stdout.write(`${JSON.stringify({ phase: "submitted", promptId, queueNumber: submitted.number })}\n`);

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
        promptId,
        queueRunning: liveQueue.queue_running?.length || 0,
        queuePending: liveQueue.queue_pending?.length || 0,
      })}\n`);
      lastStatusAt = Date.now();
    }
    continue;
  }
  if (item.status?.status_str === "error") throw new Error(JSON.stringify(item.status));
  if (!item.status?.completed) continue;
  const media = item.outputs?.["17"]?.images?.[0];
  if (!media) throw new Error(`Prompt ${promptId} completed without SaveVideo output`);
  const query = new URLSearchParams({
    filename: media.filename,
    subfolder: media.subfolder || "",
    type: media.type || "output",
  });
  const bytes = Buffer.from(await (await comfy(`/view?${query}`)).arrayBuffer());
  const outputDir = path.join(animationDir, "output");
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, "PRISM-H3-splash-standard20-720p-rtx15-source.mp4");
  fs.writeFileSync(outputPath, bytes);
  process.stdout.write(`${JSON.stringify({ phase: "complete", promptId, outputPath, bytes: bytes.length })}\n`);
  break;
}

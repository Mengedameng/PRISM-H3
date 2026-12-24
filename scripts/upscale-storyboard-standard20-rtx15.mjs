import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const comfyUrl = process.env.COMFY_URL || "http://127.0.0.1:8188";
const outputDir = path.join(projectRoot, "deliverables", "storyboard-character-assets-2026-08-09", "generated-videos");
const segmentId = process.argv.find((arg) => arg.startsWith("--segment="))?.split("=")[1];
const resumePromptId = process.argv.find((arg) => arg.startsWith("--resume-prompt="))?.split("=")[1];

const segments = {
  "1": {
    slug: "segment-01-money-box",
    source: "segment-01-money-box-ref2va-standard20-720p.mp4",
    title: "分镜样片01 Standard20 RTX 1.5X ULTRA",
  },
  "2": {
    slug: "segment-02-breakup-note",
    source: "segment-02-breakup-note-ref2va-standard20-720p.mp4",
    title: "分镜样片02 Standard20 RTX 1.5X ULTRA",
  },
};

const segment = segments[segmentId];
if (!segment) throw new Error("Use --segment=1 or --segment=2");

const sourcePath = path.join(outputDir, segment.source);
if (!fs.existsSync(sourcePath)) throw new Error(`Missing source: ${sourcePath}`);

async function comfy(pathname, init) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

async function uploadVideo(filePath) {
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: "video/mp4" }), path.basename(filePath));
  form.append("type", "input");
  form.append("subfolder", "storyboard-standard20-upscale");
  form.append("overwrite", "true");
  const result = await (await comfy("/upload/image", { method: "POST", body: form })).json();
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

const objectInfo = await (await comfy("/object_info")).json();
for (const node of ["LoadVideo", "GetVideoComponents", "RTXVideoSuperResolution", "CreateVideo", "SaveVideo"]) {
  if (!objectInfo[node]) throw new Error(`Required node unavailable: ${node}`);
}

const submissionPath = path.join(outputDir, `${segment.slug}-standard20-rtx15-submission.json`);
let uploadedVideo;
if (resumePromptId) {
  if (!fs.existsSync(submissionPath)) throw new Error(`Missing prior submission: ${submissionPath}`);
  const prior = JSON.parse(fs.readFileSync(submissionPath, "utf8"));
  if (prior.promptId !== resumePromptId) throw new Error("Resume prompt does not match the recorded submission");
  uploadedVideo = prior.uploadedVideo;
} else {
  const queue = await (await comfy("/queue")).json();
  if (queue.queue_running?.length || queue.queue_pending?.length) {
    throw new Error("ComfyUI queue is not empty; refusing to submit a duplicate task");
  }
  uploadedVideo = await uploadVideo(sourcePath);
}
const link = (node, output = 0) => [String(node), output];
const workflow = {
  "1": { inputs: { file: uploadedVideo }, class_type: "LoadVideo" },
  "2": { inputs: { video: link(1) }, class_type: "GetVideoComponents" },
  "3": {
    inputs: {
      images: link(2, 0),
      resize_type: "scale by multiplier",
      "resize_type.scale": 1.5,
      quality: "ULTRA",
    },
    class_type: "RTXVideoSuperResolution",
  },
  "4": {
    inputs: {
      images: link(3),
      fps: link(2, 2),
      audio: link(2, 1),
      bit_depth: link(2, 3),
    },
    class_type: "CreateVideo",
  },
  "5": {
    inputs: {
      filename_prefix: `video/${segment.slug}_REF2VA_STANDARD20_720P_RTX15_ULTRA`,
      format: "auto",
      codec: "auto",
      video: link(4),
    },
    class_type: "SaveVideo",
  },
};

fs.mkdirSync(outputDir, { recursive: true });
const submission = {
  startedAt: new Date().toISOString(),
  segment: segmentId,
  sourcePath,
  uploadedVideo,
  parameters: { scale: 1.5, quality: "ULTRA", targetWidth: 1920, targetHeight: 1080 },
  workflow,
};

let promptId = resumePromptId;
if (!promptId) {
  const submitted = await (await comfy("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: workflow,
      client_id: `codex-${segment.slug}-standard20-rtx15-ultra`,
      extra_data: {
        h3_local_console: {
          title: segment.title,
          operation: "postprocess-existing-video",
          source_generation_steps: 20,
          rtx_upscale: true,
          rtx_upscale_scale: 1.5,
          rtx_upscale_quality: "ULTRA",
        },
      },
    }),
  })).json();
  if (!submitted.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(submitted)}`);
  promptId = submitted.prompt_id;
  fs.writeFileSync(submissionPath, JSON.stringify({ ...submission, promptId }, null, 2));
  process.stdout.write(`${JSON.stringify({ phase: "submitted", segment: segmentId, promptId, queueNumber: submitted.number, submissionPath })}\n`);
} else {
  process.stdout.write(`${JSON.stringify({ phase: "resumed", segment: segmentId, promptId, submissionPath })}\n`);
}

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

  const historyPath = path.join(outputDir, `${segment.slug}-standard20-rtx15-history.json`);
  fs.writeFileSync(historyPath, JSON.stringify(item, null, 2));
  if (item.status?.status_str === "error") throw new Error(`Upscale failed; history saved to ${historyPath}`);
  if (!item.status?.completed) continue;

  const media = item.outputs?.["5"]?.images?.[0];
  if (!media) throw new Error(`Completed without SaveVideo output; history saved to ${historyPath}`);
  const query = new URLSearchParams({ filename: media.filename, subfolder: media.subfolder || "", type: media.type || "output" });
  const bytes = Buffer.from(await (await comfy(`/view?${query}`)).arrayBuffer());
  const outputPath = path.join(outputDir, `${segment.slug}-ref2va-standard20-720p-rtx15-ultra.mp4`);
  fs.writeFileSync(outputPath, bytes);
  process.stdout.write(`${JSON.stringify({ phase: "complete", segment: segmentId, promptId, outputPath, bytes: bytes.length, historyPath })}\n`);
  break;
}

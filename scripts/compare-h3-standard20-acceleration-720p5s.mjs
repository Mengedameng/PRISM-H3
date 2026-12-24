import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const comfyUrl = process.env.COMFY_URL || "http://127.0.0.1:8199";
const outputDir = path.join(projectRoot, "artifacts", "h3-acceleration-compare-20260902");
const resultTag = String(process.env.RESULT_TAG || "").trim().replace(/[^a-zA-Z0-9_-]+/g, "_");
const seed = 2026090201;
const prompt = `integrated_multimodal_description: [Shot 1] Live-action cinematic footage. A medium-wide shot frames a small red wind-up toy robot walking across a rain-wet dark wooden workbench in a warmly lit workshop at night. The camera tracks slowly to the right with small, steady movement as the robot takes several deliberate mechanical steps, its arms swinging and tiny feet making brief splashes through shallow droplets. A brass desk lamp remains in the left background while cool rain streaks the window behind it; reflections move consistently across the wet wood. Near the end, the robot slows, turns its square head toward the camera, and stops with both feet planted.

overall_soundscape: Steady rain taps against the window beneath a low workshop room tone. Small metal joints click with each step, tiny feet tap the wet wood, and droplets splash softly.

non_diegetic_music: N/A`;

const cases = [
  { id: "A", label: "standard20_sage", teSpeed: false, spectrum: false },
  { id: "B", label: "standard20_sage_te_speed", teSpeed: true, spectrum: false },
  { id: "C", label: "standard20_sage_spectrum", teSpeed: false, spectrum: true },
];
const requestedCaseIds = new Set(
  String(process.env.COMPARE_CASES || "A,B,C")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean),
);
const selectedCases = cases.filter((testCase) => requestedCaseIds.has(testCase.id));
if (!selectedCases.length) throw new Error("COMPARE_CASES did not select A, B, or C");

async function comfy(pathname, init) {
  const response = await fetch(`${comfyUrl}${pathname}`, init);
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
}

const link = (node, output = 0) => [String(node), output];

function buildWorkflow(testCase) {
  const modelNode = testCase.teSpeed ? 7 : testCase.spectrum ? 8 : 6;
  const workflow = {
    "2": {
      inputs: {
        prompt,
        width: 1280,
        height: 736,
        length: 124,
        clip: link(9),
        vae: link(10),
      },
      class_type: "MiniMaxH3ImageToVideo",
      _meta: { title: `H3 acceleration comparison ${testCase.id}` },
    },
    "3": { inputs: { noise_seed: seed }, class_type: "RandomNoise" },
    "4": {
      inputs: { scheduler: "simple", steps: 20, denoise: 1, model: link(modelNode) },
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
    "9": {
      inputs: { clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type: "minimax", device: "default" },
      class_type: "CLIPLoader",
    },
    "10": { inputs: { vae_name: "minimax_h3_video_vae_fp16.safetensors" }, class_type: "VAELoader" },
    "11": { inputs: { vae_name: "minimax_h3_audio_vae_fp32.safetensors" }, class_type: "VAELoader" },
    "12": { inputs: { model: link(modelNode), conditioning: link(2) }, class_type: "BasicGuider" },
    "13": { inputs: { sampler_name: "res_multistep" }, class_type: "KSamplerSelect" },
    "14": {
      inputs: { noise: link(3), guider: link(12), sampler: link(13), sigmas: link(4), latent_image: link(2, 1) },
      class_type: "SamplerCustomAdvanced",
    },
    "15": { inputs: { samples: link(14), vae: link(10) }, class_type: "VAEDecode" },
    "16": { inputs: { samples: link(14), vae: link(11) }, class_type: "VAEDecodeAudio" },
    "17": { inputs: { image: link(15), width: 1280, height: 720, x: 0, y: 8 }, class_type: "ImageCrop" },
    "18": { inputs: { fps: 24, bit_depth: 8, images: link(17), audio: link(16) }, class_type: "CreateVideo" },
    "19": {
      inputs: {
        filename_prefix: `video/acceleration_compare_20260902/${testCase.id}_${testCase.label}${resultTag ? `_${resultTag}` : ""}`,
        format: "auto",
        codec: "auto",
        video: link(18),
      },
      class_type: "SaveVideo",
    },
  };

  if (testCase.teSpeed) {
    workflow["7"] = {
      inputs: {
        model: link(6),
        processing_control_value: 0.12,
        processing_percent_1: 0.1,
        processing_percent_2: 0.9,
        mcs: 2,
        device: "auto",
        cache_depth: 0.75,
      },
      class_type: "TESpeedMiniMaxH3",
    };
  }

  if (testCase.spectrum) {
    workflow["8"] = {
      inputs: {
        model: link(6),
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
      },
      class_type: "SpectrumApplyMiniMaxH3",
    };
  }

  return workflow;
}

async function assertReady() {
  const queue = await (await comfy("/queue")).json();
  if (queue.queue_running?.length || queue.queue_pending?.length) {
    throw new Error("ComfyUI queue is not empty; refusing to submit another comparison case");
  }
}

async function runCase(testCase) {
  await assertReady();
  const submittedAt = Date.now();
  const submitted = await (await comfy("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: buildWorkflow(testCase),
      client_id: `codex-h3-acceleration-compare-${testCase.id.toLowerCase()}`,
      extra_data: {
        h3_local_console: {
          title: testCase.label,
          mode: "text-to-video",
          target_seconds: 5,
          actual_frames: 124,
          source_dimensions: "1280x736",
          saved_dimensions: "1280x720",
          steps: 20,
          seed,
          sage: true,
          te_speed: testCase.teSpeed,
          spectrum: testCase.spectrum,
          turbo: false,
          rtx_upscale: false,
        },
      },
    }),
  })).json();
  if (!submitted.prompt_id) throw new Error(`Submission failed: ${JSON.stringify(submitted)}`);
  const promptId = submitted.prompt_id;
  process.stdout.write(`${JSON.stringify({ phase: "submitted", case: testCase.id, promptId })}\n`);

  let lastStatusAt = 0;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const history = await (await comfy(`/history/${promptId}`)).json();
    const item = history[promptId];
    if (!item) {
      if (Date.now() - lastStatusAt >= 30000) {
        const queue = await (await comfy("/queue")).json();
        process.stdout.write(`${JSON.stringify({
          phase: "running",
          case: testCase.id,
          promptId,
          elapsedSec: Math.round((Date.now() - submittedAt) / 1000),
          queueRunning: queue.queue_running?.length || 0,
          queuePending: queue.queue_pending?.length || 0,
        })}\n`);
        lastStatusAt = Date.now();
      }
      continue;
    }
    if (item.status?.status_str === "error") {
      throw new Error(`Case ${testCase.id} failed: ${JSON.stringify(item.status)}`);
    }
    if (!item.status?.completed) continue;
    const media = item.outputs?.["19"]?.images?.[0];
    if (!media) throw new Error(`Case ${testCase.id} completed without SaveVideo output`);
    const query = new URLSearchParams({
      filename: media.filename,
      subfolder: media.subfolder || "",
      type: media.type || "output",
    });
    const bytes = Buffer.from(await (await comfy(`/view?${query}`)).arrayBuffer());
    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(
      outputDir,
      `${testCase.id}_${testCase.label}${resultTag ? `_${resultTag}` : ""}_1280x720_124f.mp4`,
    );
    fs.writeFileSync(outputPath, bytes);
    const result = {
      case: testCase.id,
      label: testCase.label,
      promptId,
      submittedAt: new Date(submittedAt).toISOString(),
      completedAt: new Date().toISOString(),
      elapsedSec: Math.round((Date.now() - submittedAt) / 100) / 10,
      outputPath,
      bytes: bytes.length,
      status: item.status,
    };
    process.stdout.write(`${JSON.stringify({ phase: "complete", ...result })}\n`);
    return result;
  }
}

const objectInfo = await (await comfy("/object_info")).json();
for (const required of [
  "MiniMaxH3ImageToVideo",
  "MiniMaxH3MemoryEfficientSageAttentionPatch",
  "TESpeedMiniMaxH3",
  "SpectrumApplyMiniMaxH3",
]) {
  if (!objectInfo[required]) throw new Error(`Required node missing: ${required}`);
}

fs.mkdirSync(outputDir, { recursive: true });
const results = [];
for (const testCase of selectedCases) results.push(await runCase(testCase));
const reportPath = path.join(outputDir, `run-results${resultTag ? `-${resultTag}` : ""}.json`);
fs.writeFileSync(
  reportPath,
  `${JSON.stringify({ comfyUrl, seed, prompt, cases: selectedCases, results }, null, 2)}\n`,
);
process.stdout.write(`${JSON.stringify({ phase: "all_complete", reportPath })}\n`);

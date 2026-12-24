import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../lib/rtx-upscale-workflow.ts", import.meta.url), "utf8");
const upscaleRoute = await readFile(new URL("../app/api/upscale/route.ts", import.meta.url), "utf8");
const uploadRoute = await readFile(new URL("../app/api/upload/route.ts", import.meta.url), "utf8");
const upscaleHistoryRoute = await readFile(new URL("../app/api/upscale-history/route.ts", import.meta.url), "utf8");
const statusRoute = await readFile(new URL("../app/api/status/route.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const main = await readFile(new URL("../electron/main.cjs", import.meta.url), "utf8");
const preload = await readFile(new URL("../electron/preload.cjs", import.meta.url), "utf8");
const upscaleModel = await readFile(new URL("../lib/upscale-model.ts", import.meta.url), "utf8");

test("standalone RTX upscale preserves source timing, audio and bit depth", () => {
  assert.match(workflow, /class_type: "LoadVideo"/);
  assert.match(workflow, /class_type: "GetVideoComponents"/);
  assert.match(workflow, /class_type: "RTXVideoSuperResolution"/);
  assert.match(workflow, /fps: link\("2", 2\)/);
  assert.match(workflow, /audio: link\("2", 1\)/);
  assert.match(workflow, /bit_depth: link\("2", 3\)/);
  assert.match(workflow, /class_type: "SaveVideo"/);
});

test("Linux model upscale preserves source timing and supports target multipliers", () => {
  assert.match(workflow, /buildModelUpscaleWorkflow/);
  assert.match(workflow, /class_type: "UpscaleModelLoader"/);
  assert.match(workflow, /class_type: "ImageUpscaleWithModel"/);
  assert.match(workflow, /class_type: "ImageScaleBy"/);
  assert.match(workflow, /scale_by: config\.scale \/ nativeScale/);
  assert.match(workflow, /config\.scale !== nativeScale/);
  assert.match(upscaleModel, /real_esrgan_x2plus/);
  assert.match(upscaleModel, /requestedScale <= 2 \? 2 : 4/);
});

test("upscale API validates capabilities and queues exactly one workflow", () => {
  assert.match(upscaleRoute, /videoSuperResolutionAvailable/);
  assert.match(upscaleRoute, /videoSuperResolutionBackend/);
  assert.match(upscaleRoute, /buildModelUpscaleWorkflow/);
  assert.match(upscaleRoute, /buildRtxUpscaleWorkflow/);
  assert.match(upscaleRoute, /chooseUpscaleModelForScale/);
  assert.match(upscaleRoute, /comfyFetch\("\/prompt"/);
  assert.doesNotMatch(upscaleRoute, /retry/i);
});

test("frontend exposes independent upscale selection and durable history", () => {
  assert.match(page, /view === "upscale"/);
  assert.match(page, /submitStandaloneUpscale/);
  assert.match(page, /standaloneUpscaleScale/);
  assert.match(page, /standaloneUpscaleQuality/);
  assert.match(page, /prepareUpscaleFromHistory/);
  assert.match(workflow, /PRISM_H3_UPSCALE_/);
  assert.match(upscaleHistoryRoute, /RTXVideoSuperResolution/);
});

test("upscale workbench shows upload failures in place with a useful large-file message", () => {
  assert.match(page, /const MAX_VIDEO_BYTES = 250 \* 1024 \* 1024/);
  assert.match(uploadRoute, /video: 250 \* 1024 \* 1024/);
  assert.match(page, /function friendlyUpscaleError/);
  assert.match(page, /maximum request body size\\s\+\\d\+\\s\+exceeded/i);
  assert.match(page, /新版独立超分支持最大 250MB 视频/);
  assert.match(page, /role=\{error \? "alert" : "status"\}/);
  assert.match(page, /setError\(friendlyUpscaleError/);
});

test("standalone upscale has an isolated queue and live workbench progress", () => {
  assert.match(statusRoute, /kind\s*=\s*"upscale"/);
  assert.match(statusRoute, /runningJobs/);
  assert.match(statusRoute, /pendingJobs/);
  assert.match(upscaleRoute, /client_id:\s*"h3-local-console"/);
  assert.match(page, /type UpscaleProgress/);
  assert.match(page, /jobKindsRef/);
  assert.match(page, /upscale-inline-progress/);
  assert.match(page, /upscaleQueueJobs/);
});

test("completed upscale cards expose a draggable before-after comparison", () => {
  assert.match(page, /function UpscaleComparison/);
  assert.match(page, /aria-label="拖动查看超分前后对比"/);
  assert.match(page, /upscale-comparison-line/);
  assert.match(page, /storedInputMediaUrl/);
});

test("desktop open and reveal actions remain scoped to known output roots", () => {
  assert.match(preload, /openMediaFile/);
  assert.match(preload, /showMediaInFolder/);
  assert.match(main, /managedOutputPath/);
  assert.match(main, /desktop:open-media-file/);
  assert.match(main, /desktop:show-media-in-folder/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../lib/h3-workflow.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const historyRoute = await readFile(new URL("../app/api/history/route.ts", import.meta.url), "utf8");

test("declares every supported aspect ratio and every resolution tier", () => {
  for (const ratio of ["16:9", "9:16", "1:1", "4:3", "3:4"]) {
    assert.match(workflow, new RegExp(`"${ratio.replace(":", "\\:")}"`));
  }
  for (const tier of ["480p", "720p", "1080p"]) {
    assert.match(workflow, new RegExp(`"${tier}":`));
  }
  for (const dimensions of [
    "864, height: 480", "480, height: 864",
    "640, height: 640", "960, height: 960", "1440, height: 1440",
    "768, height: 576", "1152, height: 864", "1664, height: 1248",
    "576, height: 768", "864, height: 1152", "1248, height: 1664",
  ]) {
    assert.match(workflow, new RegExp(dimensions));
  }
});

test("supports bounded custom 2560x1440 generation dimensions", () => {
  assert.match(workflow, /ResolutionKey = "480p" \| "720p" \| "1080p" \| "custom"/);
  assert.match(workflow, /maxEdge: 2560/);
  assert.match(workflow, /maxPixels: 2560 \* 1440/);
  assert.match(workflow, /宽高必须是32的倍数/);
  assert.match(page, /2560×1440 预设/);
  assert.match(page, /customWidth: resolution === "custom"/);
});

test("persists drafts and media snapshots outside the random frontend origin", () => {
  assert.match(page, /window\.h3Desktop\.saveDraft/);
  assert.match(page, /window\.h3Desktop\.saveDraftAsset/);
  assert.match(page, /await persistDraftNow\(\)/);
  assert.match(page, /restoreDraftReferences/);
});

test("normalizes first and last frames without silent stretching by default", () => {
  assert.match(workflow, /class_type: "ImageScale"/);
  assert.match(workflow, /config\.frameFit === "stretch" \? "disabled" : "center"/);
  assert.match(page, /useState<FrameFit>\("cover"\)/);
  assert.match(page, /setFrameFit\("stretch"\)/);
});

test("keeps first-frame and first-last drafts isolated while queued uploads stay immutable", () => {
  assert.match(page, /const \[firstFrame, setFirstFrame\]/);
  assert.match(page, /const \[firstLastFirstFrame, setFirstLastFirstFrame\]/);
  assert.match(page, /mode === "first-last" \? firstLastFirstFrame : firstFrame/);
  assert.match(page, /storedFirst = await uploadFile\(activeFirstFrame\.file/);
  assert.match(workflow, /inputs: \{ image: config\.firstFrame \}/);
});

test("history can migrate old records and restore durable local references", () => {
  assert.match(historyRoute, /aspectRatioKey/);
  assert.match(historyRoute, /findNode\(graph, "ImageScale"\)/);
  assert.match(page, /reference\) => reference\.type === "asset"/);
  assert.match(page, /fetch\(mediaUrl\(reference\), \{ cache: "no-store" \}\)/);
  assert.match(page, /已恢复提示词、参数和本地参考素材/);
});

test("offers both LightX2V v1.0 variants as recommendations without locking controls", () => {
  assert.match(workflow, /"lightx2v-544p-v1" \| "lightx2v-768p-v1"/);
  assert.match(workflow, /class_type: "LoraLoaderModelOnly"/);
  assert.match(workflow, /class_type: "MiniMaxH3SigmaShift"/);
  assert.match(workflow, /shift_video: is768p \? 6 : 12/);
  assert.match(page, /LightX2V 8步 544p v1\.0/);
  assert.match(page, /推荐 480P \/ 8步/);
  assert.match(page, /LightX2V 4步 768p v1\.0/);
  assert.match(page, /推荐 720P \/ 4步/);
  assert.match(workflow, /sampler_name: "euler"/);
  assert.doesNotMatch(page, /disabled=\{classicTurboActive\}/);
  assert.match(page, /推荐步数不是锁定值/);
});

test("selecting Turbo v4 applies the recommended six steps without restoring the old four-step default", () => {
  assert.match(page, /if \(model === "turbo4"\) setSteps\(6\)/);
  assert.doesNotMatch(page, /if \(model === "turbo4"\) \{\s*setSteps\(4\)/);
  assert.match(page, /Turbo v4 新版/);
  assert.match(page, /推荐 6步 · 可调/);
});

test("keeps native Spectrum available and reads legacy history metadata", () => {
  assert.doesNotMatch(workflow, /class_type: "TESpeedMiniMaxH3"/);
  assert.doesNotMatch(page, /TE 加速|setTeSpeed|effectiveTeSpeed/);
  assert.match(workflow, /runtime\.spectrum && config\.spectrum && accelerationModel === "none"/);
  assert.match(historyRoute, /findNode\(graph, "TESpeedMiniMaxH3"\)/);
});

test("defaults to a speed-first quick preview and resynchronizes restored preview drafts", () => {
  assert.match(page, /type QualityPreset = "preview" \| "standard" \| "balanced" \| "fast" \| "custom"/);
  assert.match(page, /id: "preview", label: "快速预览", detail: "480P · 4秒 · 最快可用组合"/);
  assert.match(page, /useState<QualityPreset>\("preview"\)/);
  assert.match(page, /useState<ResolutionKey>\("480p"\)/);
  assert.match(page, /const \[seconds, setSeconds\] = useState\(4\)/);
  assert.match(page, /setResolution\("480p"\);/);
  assert.match(page, /setSeconds\(4\);/);
  assert.match(page, /setRtxUpscale\(false\);/);
  assert.match(page, /previewAcceleration === "turbo4" \? 4/);
  assert.match(page, /setTurboLowVram\(previewAcceleration === "turbo4" && is8GbProfile\)/);
  assert.match(page, /setSelectedCustomLoraIds\(\[\]\)/);
  assert.match(page, /setSecondPass\(false\)/);
  assert.match(page, /previewSyncKeyRef/);
  assert.match(page, /capabilities\.turboReady/);
  assert.match(page, /capabilities\.lightx2v544Ready && mode !== "reference"/);
});

test("adds a capability-gated H3 second-pass route without XB-BOX", () => {
  assert.match(workflow, /secondPass\?: boolean/);
  assert.match(workflow, /MinimaxH3LatentUpscaler3D/);
  assert.match(workflow, /LTXVSeparateAVLatent/);
  assert.match(workflow, /LTXVConcatAVLatent/);
  assert.match(workflow, /0\.9035, 0\.6316, 0\.3158, 0\.0000/);
  assert.match(workflow, /保存一采原片/);
  assert.match(workflow, /保存二采/);
  assert.match(workflow, /getSecondPassSourceSize/);
  assert.match(workflow, /isReference \? "MiniMaxH3ReferenceToVideo" : "MiniMaxH3ImageToVideo"/);
  assert.match(workflow, /secondPassInputs\.last_frame/);
  assert.doesNotMatch(workflow, /二采增强当前只开放首帧模式/);
  assert.doesNotMatch(workflow, /XB_Sage_BlockSwap/);
  assert.match(page, /二采增强（实验）/);
  assert.match(page, /适用于文生、首帧、首尾帧和全能参考/);
  assert.match(page, /const secondPassEligible = Boolean\(capabilities\?\.secondPassAvailable\)/);
  assert.doesNotMatch(page, /二采当前仅开放：首帧模式/);
});

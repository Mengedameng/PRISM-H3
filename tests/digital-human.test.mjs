import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const require = createRequire(import.meta.url);
const { findDigitalHumanModelOutput, findDigitalHumanSegmentReviewOutput } = require("../electron/digital-human-output.cjs");

test("digital-human music and speech candidate keeps each visible segment independently editable and resumable", async () => {
  const [workbench, workflow, phaseRoute, capability, desktop, preload] = await Promise.all([
    read("app/digital-human-workbench.tsx"),
    read("lib/h3-digital-human.ts"),
    read("app/api/digital-human/phase/route.ts"),
    read("lib/h3-capabilities.ts"),
    read("electron/main.cjs"),
    read("electron/preload.cjs"),
  ]);
  assert.match(workbench, /音乐演唱/);
  assert.match(workbench, /口播/);
  assert.match(workbench, /updateSegment/);
  assert.match(workbench, /item\.index < segmentIndex/);
  assert.match(workbench, /修改保留前段并重置本段及后续依赖/);
  assert.match(workbench, /loadDigitalHumanTasks/);
  assert.match(workbench, /saveDigitalHumanTasks/);
  assert.match(workbench, /separateDigitalHumanAudio/);
  assert.match(workbench, /finalizeDigitalHumanVideo/);
  assert.match(workbench, /完整音乐（自动分离人声/);
  assert.match(workbench, /完整口播音频（直接驱动口型/);
  assert.match(workbench, /accelerationModel/);
  assert.match(workbench, /SageAttention/);
  assert.match(workbench, /Spectrum/);
  assert.match(workbench, /LightX2V不用于Ref2VA数字人链路/);
  assert.match(workflow, /H3ContinuousDigitalHumanStartV14/);
  assert.match(workflow, /buildDigitalHumanQualityWorkflow/);
  assert.match(workflow, /H3ContinuousAudioStartI2VV13/);
  assert.match(workflow, /previous_latent: link\(previousSampler/);
  assert.match(workflow, /accelerationModel: "turbo4", steps: 6, sage: false, spectrum: false/);
  assert.match(workflow, /H3ContinuousAudioContinueV12/);
  assert.match(workflow, /H3ContinuousSaveLatent/);
  assert.match(workflow, /previousAudioSourceStartFrame/);
  assert.match(workflow, /HERRGOTTS_CONTEXT_FRAMES/);
  assert.match(workflow, /DIGITAL_HUMAN_PREROLL_FRAMES = 107/);
  assert.match(workflow, /const prerollFrames = DIGITAL_HUMAN_PREROLL_FRAMES/);
  assert.match(workflow, /MiniMaxH3TurboLoRA/);
  assert.match(workflow, /MiniMaxH3SigmaShift/);
  assert.match(workflow, /MiniMaxH3MemoryEfficientSageAttentionPatch/);
  assert.match(workflow, /SpectrumApplyMiniMaxH3/);
  assert.match(workflow, /direct-speech|original spoken-voice track/);
  assert.match(phaseRoute, /digitalHumanMusicAvailable/);
  assert.doesNotMatch(phaseRoute, /仅开放 12GB|lowVram\).*return Response/);
  assert.match(capability, /H3ContinuousDigitalHumanStartV14/);
  assert.match(capability, /H3ContinuousAudioContinueV12/);
  assert.match(desktop, /digital-human-tasks\.json/);
  assert.match(preload, /desktop:save-digital-human-tasks/);
});

test("quality-first digital human route reproduces the accepted one-graph Turbo6 lip-sync chain", async () => {
  const [workbench, workflow, route, capability] = await Promise.all([
    read("app/digital-human-workbench.tsx"), read("lib/h3-digital-human.ts"), read("app/api/digital-human/quality-run/route.ts"), read("lib/h3-capabilities.ts"),
  ]);
  assert.match(workbench, /旧连续实验/);
  assert.match(workbench, /单工作流内存续接/);
  assert.match(workbench, /submitQualityRun/);
  assert.match(workbench, /当前冻结逐段修改/);
  assert.match(workflow, /one Comfy prompt keeps/);
  assert.match(workflow, /no cut, no zoom, no pull-back, and no reframing/);
  assert.match(workflow, /bilabial consonants close both lips/);
  assert.match(workflow, /previous_audio_source_start_frame: link\(previousConditioning/);
  assert.match(route, /digital-human-quality-single-workflow/);
  assert.match(route, /steps: 6/);
  assert.match(route, /sage: false/);
  assert.match(capability, /digitalHumanQualityAvailable/);
});

test("digital-human candidate keeps final trim and source-audio restoration explicitly separate from model conditioning", async () => {
  const [workbench, workflow] = await Promise.all([
    read("app/digital-human-workbench.tsx"),
    read("lib/h3-digital-human.ts"),
  ]);
  assert.match(workbench, /自动分离人声/);
  assert.match(workbench, /源音频已精确换回/);
  assert.match(workflow, /MODEL_\$\{safeTitle\(title\)\}/);
  assert.match(workflow, /outputFramesBeforeTrim/);
  assert.doesNotMatch(workflow, /full_mix_for_final_review_only/);
});

test("music transition-cutaway option plans independent shots, not a latent continuation", async () => {
  const [workbench, workflow, desktop, preload, types, route, assembly] = await Promise.all([
    read("app/digital-human-workbench.tsx"), read("lib/h3-digital-human.ts"), read("electron/main.cjs"), read("electron/preload.cjs"), read("app/desktop.d.ts"), read("app/api/digital-human/independent-run/route.ts"), read("app/api/digital-human/assemble/route.ts"),
  ]);
  assert.match(workbench, /自动插入过渡镜头（可选）/);
  assert.match(workbench, /严格大于 2\.4 秒/);
  assert.match(workbench, /开始独立音乐镜头链/);
  assert.match(workbench, /独立镜头（默认）/);
  assert.match(workbench, /submitIndependentMusicRun/);
  assert.match(workbench, /无论开关状态，音乐主路线都不续接上一段视频/);
  assert.match(workbench, /不读取上一镜头潜变量/);
  assert.match(workflow, /DIGITAL_HUMAN_CUTAWAY_THRESHOLD_SECONDS = 2\.4/);
  assert.match(workflow, /silence\.durationSeconds > DIGITAL_HUMAN_CUTAWAY_THRESHOLD_SECONDS/);
  assert.match(workflow, /buildDigitalHumanIndependentTransitionWorkflow/);
  assert.match(workflow, /H3ContinuousDigitalHumanStartV14/);
  assert.match(workflow, /H3ContinuousAudioStartI2VV13/);
  assert.match(workflow, /MiniMaxH3ReferenceToVideo/);
  assert.match(workflow, /ref_images\.ref_image_0/);
  assert.match(workflow, /独立无声镜头/);
  assert.match(workflow, /no visible singing performance/);
  assert.match(workflow, /There is no singing, speaking, mouthing, lip articulation/);
  assert.match(workflow, /audio_start_frame: 0/);
  assert.match(workflow, /本段起唱裁切的人声/);
  assert.match(workflow, /Between \$\{formatPromptTime\(silence\.startSeconds, "start"\)\}/);
  assert.match(workflow, /Math\.ceil\(seconds \* 1000\)/);
  assert.match(workflow, /Math\.floor\(seconds \* 1000\)/);
  assert.doesNotMatch(workflow, /audio_start_frame: 85 \+ shot\.sourceStartFrame/);
  assert.match(workflow, /H3ContinuousStitchSavedChainV11/);
  assert.match(workflow, /video_crossfade_frames: 0/);
  assert.match(route, /digital-human-independent-music-workflow/);
  assert.match(assembly, /digital-human-independent-music-assembly/);
  assert.match(desktop, /silencedetect=n=-32dB:d=0\.25/);
  assert.match(desktop, /independentShots/);
  assert.match(desktop, /trim=start_frame=/);
  assert.match(desktop, /vocalSilences/);
  assert.match(desktop, /prepareDigitalHumanIndependentSingingAudio/);
  assert.match(desktop, /vocals-independent-S/);
  assert.match(preload, /prepare-digital-human-independent-singing-audio/);
  assert.match(types, /vocalSilences: Array/);
  assert.match(types, /prepareDigitalHumanIndependentSingingAudio/);
  assert.match(types, /independentShots/);
});

test("digital-human supports first-frame, optional character and scene references, text speech, and standalone audio tools", async () => {
  const [workbench, workflow, phaseRoute, desktop, preload, types, nodeSource] = await Promise.all([
    read("app/digital-human-workbench.tsx"), read("lib/h3-digital-human.ts"), read("app/api/digital-human/phase/route.ts"),
    read("electron/main.cjs"), read("electron/preload.cjs"), read("app/desktop.d.ts"),
    read("packaging/deliverables/herrgotts-h3-infinite-v121-20260816/Herrgotts-H3-Infinite-Continuation-Suite/audio_lipsync_nodes.py"),
  ]);
  assert.match(workbench, /成品首帧模式/);
  assert.match(workbench, /人物\/场景参考/);
  assert.match(workbench, /人物图片（可选）/);
  assert.match(workbench, /场景图片（可选）/);
  assert.match(workbench, /ImageDropPasteZone/);
  assert.match(workbench, /Ctrl\+V粘贴或拖入/);
  assert.match(workbench, /onPaste=\{pastedImage\}/);
  assert.match(workbench, /onDrop=\{droppedImage\}/);
  assert.match(workbench, /人物图片（可选）选择、粘贴和拖放区|`\$\{label\}选择、粘贴和拖放区`/);
  assert.match(workbench, /手写台词\/提示词/);
  assert.match(workbench, /splitSpeechPrompt/);
  assert.match(workbench, /独立音乐工具/);
  assert.match(workbench, /仅裁切音乐/);
  assert.match(workbench, /裁切并分离人声\/伴奏/);
  assert.match(workbench, /用于下方音乐参考/);
  assert.match(workbench, /importDigitalHumanAudioToolResult/);
  assert.match(workbench, /loadLatestDigitalHumanAudioToolResult/);
  assert.match(workbench, /preparedConditioningAsset/);
  assert.match(workbench, /Turbo固定6步/);
  assert.match(workbench, /SageAttention（可用时默认开启）/);
  assert.match(workbench, /创建后自动连续生成全部分段并合并成片/);
  assert.match(workbench, /开始连续生成全部分段并自动合并/);
  assert.match(workbench, /开始前可修改/);
  assert.match(workbench, /hasTaskStarted/);
  assert.match(workbench, /updateTaskSettings/);
  assert.match(workbench, /chooseKind\("speech"\)/);
  assert.doesNotMatch(workbench, /隐藏预热/);
  assert.match(workbench, /digital-human-segment-review/);
  assert.match(workbench, /口型有问题/);
  assert.match(workbench, /buildDigitalHumanSegmentReviews/);
  assert.match(workbench, /AudioTrimEditor/);
  assert.match(workbench, /播放选中片段/);
  assert.match(workbench, /音乐裁剪进度条/);
  assert.match(workbench, /裁剪开始端点/);
  assert.match(workbench, /裁剪结束端点/);
  assert.match(workflow, /H3ContinuousDigitalHumanStartV14/);
  assert.match(workflow, /H3ContinuousContinueV11/);
  assert.match(phaseRoute, /visualMode === "first-frame"/);
  assert.match(phaseRoute, /speechSource === "audio"/);
  assert.match(phaseRoute, /body\.accelerationModel === "turbo4" \? 6 : Number\(body\.steps\)/);
  assert.match(desktop, /processDigitalHumanAudioTool/);
  assert.match(desktop, /importDigitalHumanAudioToolResult/);
  assert.match(desktop, /loadLatestDigitalHumanAudioToolResult/);
  assert.match(desktop, /buildDigitalHumanSegmentReviews/);
  assert.match(preload, /build-digital-human-segment-reviews/);
  assert.match(desktop, /prepared vocal stem reused/);
  assert.match(desktop, /atrim=start=/);
  assert.match(preload, /process-digital-human-audio-tool/);
  assert.match(preload, /import-digital-human-audio-tool-result/);
  assert.match(preload, /load-latest-digital-human-audio-tool-result/);
  assert.match(types, /processDigitalHumanAudioTool/);
  assert.match(types, /importDigitalHumanAudioToolResult/);
  assert.match(types, /loadLatestDigitalHumanAudioToolResult/);
  assert.match(nodeSource, /class H3ContinuousDigitalHumanStartV14/);
  assert.match(nodeSource, /character_image/);
  assert.match(nodeSource, /scene_image/);
});

test("desktop audio bridge uses offline Demucs, 85-frame preroll compensation and verified exact final remux", async () => {
  const [desktop, helper, script, preload, types] = await Promise.all([
    read("electron/main.cjs"),
    read("electron/digital-human-output.cjs"),
    read("tools/digital-human-audio/separate.py"),
    read("electron/preload.cjs"),
    read("app/desktop.d.ts"),
  ]);
  assert.match(desktop, /HF_HUB_OFFLINE: "1"/);
  assert.match(desktop, /kind === "speech"/);
  assert.match(desktop, /direct-speech/);
  assert.match(desktop, /Math\.round\(\(85 \/ 24\) \* 44100\)/);
  assert.match(desktop, /adelay=\$\{prerollSamples\}S/);
  assert.match(desktop, /atrim=duration=\$\{duration\}/);
  assert.match(desktop, /Math\.abs\(actualSeconds - sourceSeconds\)/);
  assert.match(desktop, /"-f", "null"/);
  assert.match(helper, /video.*digital-human.*taskId/s);
  assert.match(helper, /\^MODEL_\(\?!REVIEW_\)\.\*\\\.mp4\$/);
  assert.match(script, /--two-stems=vocals/);
  assert.match(script, /"-d", "cpu"/);
  assert.match(preload, /desktop:separate-digital-human-audio/);
  assert.match(preload, /desktop:finalize-digital-human-video/);
  assert.match(types, /digitalHumanAudio/);
  assert.match(types, /mediaReady/);
  assert.match(types, /conditioningAudio/);
});

test("unapproved smart-writing and standalone last-frame mode stay detached from the active runtime", async () => {
  const [page, workflow, desktop, preload] = await Promise.all([
    read("app/page.tsx"), read("lib/h3-workflow.ts"), read("electron/main.cjs"), read("electron/preload.cjs"),
  ]);
  assert.doesNotMatch(page, /智能撰写|promptAssist/);
  assert.doesNotMatch(desktop, /prompt-assist|promptAssist/);
  assert.doesNotMatch(preload, /prompt-assist|promptAssist/);
  assert.doesNotMatch(workflow, /"last"/);
});

test("digital-human model output recovery stays inside the exact task folder", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prism-dh-output-"));
  const taskId = "dh-1787216000000-abc12345";
  const folder = path.join(root, "video", "digital-human", taskId);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "MODEL_first.mp4"), "first");
  fs.writeFileSync(path.join(folder, "MODEL_latest.mp4"), "latest");
  fs.writeFileSync(path.join(folder, "MODEL_REVIEW_S02_preview.mp4"), "preview");
  fs.writeFileSync(path.join(folder, "FINAL_ignore.mp4"), "final");
  fs.utimesSync(path.join(folder, "MODEL_first.mp4"), new Date(1000), new Date(1000));
  fs.utimesSync(path.join(folder, "MODEL_latest.mp4"), new Date(2000), new Date(2000));
  fs.utimesSync(path.join(folder, "MODEL_REVIEW_S02_preview.mp4"), new Date(3000), new Date(3000));
  try {
    assert.equal(findDigitalHumanModelOutput([root], taskId)?.filename, "MODEL_latest.mp4");
    assert.equal(findDigitalHumanSegmentReviewOutput([root], taskId, 2)?.filename, "MODEL_REVIEW_S02_preview.mp4");
    assert.throws(() => findDigitalHumanModelOutput([root], "../escape"), /任务编号无效/);
    assert.throws(() => findDigitalHumanSegmentReviewOutput([root], taskId, 0), /分段编号无效/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("each successful digital-human segment receives an immediate no-model review player before assembly", async () => {
  const [workbench, workflow, route, desktop, preload, types] = await Promise.all([
    read("app/digital-human-workbench.tsx"), read("lib/h3-digital-human.ts"), read("app/api/digital-human/segment-review/route.ts"),
    read("electron/main.cjs"), read("electron/preload.cjs"), read("app/desktop.d.ts"),
  ]);
  assert.match(workbench, /submitSegmentPreview/);
  assert.match(workbench, /正在解码S/);
  assert.match(workbench, /findDigitalHumanSegmentReviewOutput/);
  assert.match(workbench, /finalizeDigitalHumanSegmentReview/);
  assert.match(workbench, /重新生成本段预览/);
  assert.match(workbench, /全部出现后再合并/);
  assert.match(workflow, /buildDigitalHumanSegmentReviewWorkflow/);
  assert.match(workflow, /first_clip: clipIndex, last_clip: clipIndex/);
  assert.match(route, /digital-human-segment-review/);
  assert.match(desktop, /finalizeDigitalHumanSegmentReview/);
  assert.match(preload, /find-digital-human-segment-review-output/);
  assert.match(types, /finalizeDigitalHumanSegmentReview/);
});

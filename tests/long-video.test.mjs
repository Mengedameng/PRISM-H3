import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveLongVideoStatus } from "../lib/long-video-status.ts";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const require = createRequire(import.meta.url);
const { findLongVideoOutput, mergeLongVideoProjects, scanLongVideoProjects, materializeLongVideoLatentChain } = require("../electron/long-video-output.cjs");

test("Herrgotts workflow keeps the approved freeze-aware chain invariants", async () => {
  const [workflow, route, history] = await Promise.all([
    read("lib/h3-herrgotts-video.ts"),
    read("app/api/generate/route.ts"),
    read("app/api/history/route.ts"),
  ]);
  assert.match(workflow, /HERRGOTTS_CONTEXT_FRAMES = 22/);
  assert.match(workflow, /H3ContinuousStartV11/);
  assert.match(workflow, /H3 首段 · 可选关键帧与 @参考图/);
  assert.match(workflow, /H3ContinuousContinueV11/);
  assert.match(workflow, /H3ContinuousAnalyzeHandoverV11/);
  assert.match(workflow, /H3ContinuousSaveLatent/);
  assert.match(workflow, /H3ContinuousLoadLatent/);
  assert.match(workflow, /H3ContinuousStitchSavedChainV11/);
  assert.match(workflow, /video_crossfade_frames: 4/);
  assert.match(workflow, /audio_crossfade_ms: 15/);
  assert.match(workflow, /index - 1/);
  assert.match(route, /motionContextAvailable/);
  assert.doesNotMatch(route, /长视频续接首版仅对12GB稳定档开放|8GB目标机验证完成前不开放/);
  assert.match(route, /lowVram: lowVramProfile/);
  assert.doesNotMatch(route, /Herrgotts正式候选当前固定使用原生20步/);
  assert.match(route, /首帧参考参数无效/);
  assert.match(route, /尾帧参考参数无效/);
  assert.match(workflow, /MiniMaxH3TurboLoRA/);
  assert.match(workflow, /MiniMaxH3TurboSampler/);
  assert.match(workflow, /LightX2V 4步 768p v1\.0/);
  assert.match(workflow, /MiniMaxH3MemoryEfficientSageAttentionPatch/);
  assert.match(workflow, /SpectrumApplyMiniMaxH3/);
  assert.match(workflow, /config\.lastFrame \? \{ last_frame: link\("6"\) \} : \{\}/);
  assert.match(workflow, /组合本段明确调用的参考图/);
  assert.match(workflow, /ImageBatch/);
  assert.match(history, /motionContext/);
  assert.match(history, /motionTrim\?\.inputs\?\.trim_frames/);
  assert.match(history, /H3ContinuousStartV11/);
  assert.match(history, /H3ContinuousContinueV11/);
  assert.match(history, /h3_local_console/);
  assert.match(history, /operation\.startsWith\("herrgotts"\)/);
  assert.match(history, /herrgottsReferences/);
});

test("long-video director sequences segments, stops on failure and assembles accepted outputs", async () => {
  const [page, workbench, assemble, status, preload, desktop, packageJson, promptExample] = await Promise.all([
    read("app/page.tsx"),
    read("app/long-video-workbench.tsx"),
    read("app/api/long-video/assemble/route.ts"),
    read("app/api/long-video/status/route.ts"),
    read("electron/preload.cjs"),
    read("electron/main.cjs"),
    read("package.json"),
    read("docs/PRISM-H3-无缝长视频四段中文提示词示例-月面温室.txt"),
  ]);
  assert.match(page, /无缝长视频/);
  assert.doesNotMatch(workbench, /首次注入第/);
  assert.match(workbench, /compileSelectedPictureMentions/);
  assert.match(workbench, /输入 @ 调用本段需要的人物\/道具参考图/);
  assert.match(workbench, /未调用的图片不会进入该段/);
  assert.match(workbench, /referenceImages: selectedReferences\.indexes/);
  assert.match(workbench, /lastFrameStored/);
  assert.match(workbench, /首帧参考（可选）/);
  assert.match(workbench, /尾帧参考（可选）/);
  assert.match(workbench, /首帧、尾帧和人物\/道具图片均可按需添加为参考/);
  assert.match(workbench, /SingleImageDropZone/);
  assert.match(workbench, /MultiImageDropZone/);
  assert.match(workbench, /onDrop=\{drop\}/);
  assert.match(workbench, /long-image-thumb/);
  assert.match(workbench, /点击选择或直接拖入/);
  assert.match(workbench, /已加入 \$\{items\.length\} 张/);
  assert.match(workbench, /8GB轻量档已开放长视频实验入口/);
  assert.doesNotMatch(workbench, /首版续接仅开放 12GB 稳定档/);
  assert.match(workbench, /turboLowVram: lowVram && frozen\.accelerationModel === "turbo4"/);
  assert.doesNotMatch(workbench, /Herrgotts续接需要上传第1段首帧/);
  assert.doesNotMatch(workbench, /Herrgotts续接需要为每一段上传尾帧锚点/);
  assert.match(workbench, /Herrgotts H3 Infinite v1.2.1/);
  assert.match(workbench, /accelerationOptions\.map/);
  assert.match(workbench, /applyAccelerationModel/);
  assert.match(workbench, /useState\(false\)/);
  assert.match(workbench, /setSage\(saved\.sage && sageAvailable\)/);
  assert.match(workbench, /sage: sage && sageAvailable/);
  assert.match(workbench, /spectrum: accelerationModel === "none" && spectrum && spectrumAvailable/);
  assert.match(workbench, /无缝长视频导演台/);
  assert.doesNotMatch(workbench, /无缝长视频导演台（候选）/);
  assert.doesNotMatch(workbench, /22帧请求上下文和Balanced Auto Handover保持/);
  assert.match(workbench, /每一段都要填写一份独立完整的提示词/);
  assert.match(workbench, /每段只注入该段提示词通过 @图片编号 明确调用的参考图/);
  assert.match(workbench, /四段月面温室/);
  assert.match(workbench, /openLongVideoPromptGuide/);
  assert.doesNotMatch(workbench, /自动估算段数并拆分|splitLongVideoScript/);
  assert.match(workbench, /status: "failed"/);
  assert.match(workbench, /仅重试当前失败段/);
  assert.match(workbench, /查看和修改提示词/);
  assert.match(workbench, /只参考前面已选片段/);
  assert.match(workbench, /同时参考前后片段/);
  assert.match(workbench, /合并所选版本/);
  assert.match(workbench, /long-seam-marker/);
  assert.match(workbench, /prepareLongVideoSegmentVersion/);
  assert.match(workbench, /prepareLongVideoAssemblyVersion/);
  assert.match(workbench, /api\/long-video\/assemble/);
  assert.match(assemble, /Herrgotts续接节点不完整/);
  assert.match(assemble, /buildHerrgottsAssemblyWorkflow/);
  assert.match(status, /history\/\$\{encodeURIComponent\(id\)\}/);
  assert.match(status, /resolveLongVideoStatus/);
  assert.match(workbench, /MISSING_CONFIRMATION_LIMIT = 3/);
  assert.match(workbench, /检查结果并继续/);
  assert.match(workbench, /findLongVideoOutput\(current\.assemblyChainId \|\| current\.id\)/);
  assert.match(workbench, /最终合并已经结束，但前端未找到成片/);
  assert.match(workbench, /合并任务已不在队列或历史中/);
  assert.match(preload, /desktop:find-long-video-output/);
  assert.match(preload, /desktop:list-long-video-projects/);
  assert.match(preload, /desktop:list-deleted-long-video-projects/);
  assert.match(preload, /desktop:save-long-video-project/);
  assert.match(preload, /desktop:delete-long-video-project/);
  assert.match(preload, /desktop:prepare-long-video-segment-version/);
  assert.match(preload, /desktop:prepare-long-video-assembly-version/);
  assert.match(desktop, /recoverLongVideoOutput/);
  assert.match(desktop, /loadLongVideoProjects/);
  assert.match(desktop, /saveLongVideoProject/);
  assert.match(desktop, /deleted-long-video-projects\.json/);
  assert.match(desktop, /deleteLongVideoProject/);
  assert.match(desktop, /resolveBundledMediaExecutable\("ffmpeg\.exe", "PRISM_H3_FFMPEG"\)/);
  assert.match(desktop, /path\.join\(process\.resourcesPath, "ffmpeg", "bin", filename\)/);
  assert.match(packageJson, /"from": "tools\/ffmpeg"/);
  assert.match(page, /最终成片作为主记录保存，分段视频收在项目详情里/);
  assert.match(page, /单段视频/);
  assert.match(page, /item\.historyCategory === "short" \|\| !item\.chainId/);
  assert.match(page, /entry\.historyCategory !== "short"/);
  assert.match(page, /删除项目/);
  assert.match(page, /Windows 回收站/);
  assert.match(page, /重新合并现有分段/);
  assert.match(page, /返回导演台继续/);
  assert.match(page, /project\.finalMedia && allSegmentsReady/);
  assert.match(page, /restoreLongVideoProject\(project, "inspect"\)\}>回导演台修改<\/button>/);
  assert.match(preload, /desktop:open-long-video-prompt-guide/);
  assert.match(desktop, /PRISM-H3-无缝长视频四段中文提示词示例-月面温室\.txt/);
  assert.match(packageJson, /PRISM-H3-无缝长视频四段中文提示词示例-月面温室\.txt/);
  assert.match(promptExample, /S01｜陨石撞击与温室断电｜8秒/);
  assert.match(promptExample, /S02｜能源模块烧毁与门外敲击｜7秒/);
  assert.match(promptExample, /S03｜顾航进入并交出能源核心｜7秒/);
  assert.match(promptExample, /S04｜恢复能源与幼苗苏醒｜8秒/);
  assert.doesNotMatch(promptExample, /母提示词|连续性圣经|integrated_multimodal_description|subject_definitions/);
});

test("long-video versions materialize isolated latent chains and stay out of project history scans", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prism-h3-long-video-version-"));
  const parentChainId = "hg-parent-001";
  const childChainId = "hg-parent-001-s02-v2-abcdef";
  const latentFolder = path.join(root, "h3_continuous", "prism-long", parentChainId);
  fs.mkdirSync(latentFolder, { recursive: true });
  fs.writeFileSync(path.join(latentFolder, "clip_00001.safetensors"), "latent-one");
  fs.writeFileSync(path.join(latentFolder, "clip_00002.safetensors"), "latent-two");
  try {
    const result = materializeLongVideoLatentChain({
      roots: [root],
      outputRoot: root,
      targetChainId: childChainId,
      clips: [
        { chainId: parentChainId, clipIndex: 1 },
        { chainId: parentChainId, clipIndex: 2 },
      ],
      kind: "segment-version",
      parentChainId,
    });
    assert.equal(result.chainId, childChainId);
    assert.equal(fs.readFileSync(path.join(root, "h3_continuous", "prism-long", childChainId, "clip_00001.safetensors"), "utf8"), "latent-one");
    assert.equal(fs.readFileSync(path.join(root, "h3_continuous", "prism-long", childChainId, "clip_00002.safetensors"), "utf8"), "latent-two");
    assert.ok(fs.existsSync(path.join(root, "video", "long", childChainId, ".prism-long-video-child.json")));
    assert.deepEqual(scanLongVideoProjects([root]), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("long-video status rechecks history when completion lands between history and queue reads", async () => {
  const promptId = "prompt-race-001";
  let historyReads = 0;
  const result = await resolveLongVideoStatus(promptId, {
    readHistory: async () => {
      historyReads += 1;
      if (historyReads === 1) return undefined;
      return {
        outputs: { save: { images: [{ filename: "S01.mp4", subfolder: "video/long/chain", type: "output" }] } },
        status: { status_str: "success", completed: true, messages: [] },
      };
    },
    readQueue: async () => ({ queue_running: [], queue_pending: [] }),
  });
  assert.equal(historyReads, 2);
  assert.equal(result.status, "success");
  assert.deepEqual(result.media, { filename: "S01.mp4", subfolder: "video/long/chain", type: "output" });
});

test("long-video status distinguishes a running job from a confirmed missing job", async () => {
  const running = await resolveLongVideoStatus("prompt-running", {
    readHistory: async () => undefined,
    readQueue: async () => ({ queue_running: [[0, "prompt-running"]], queue_pending: [] }),
  });
  assert.equal(running.status, "running");

  let historyReads = 0;
  const missing = await resolveLongVideoStatus("prompt-missing", {
    readHistory: async () => { historyReads += 1; return undefined; },
    readQueue: async () => ({ queue_running: [], queue_pending: [] }),
  });
  assert.equal(historyReads, 2);
  assert.equal(missing.status, "missing");
});

test("next Unified update selects the Herrgotts continuation component for 8GB with rollback protection", async () => {
  const [catalogSource, installer] = await Promise.all([
    read("packaging/unified-v14/COMPONENT_CATALOG.json"),
    read("packaging/unified-v14/PRISM-H3-Unified-Install.ps1"),
  ]);
  const catalog = JSON.parse(catalogSource.replace(/^\uFEFF/, ""));
  const component = catalog.components.find((item) => item.id === "herrgotts-h3-infinite-v121");
  assert.ok(component);
  assert.equal(component.default_8gb, true);
  assert.equal(component.default_12gb, true);
  assert.match(installer, /\[string\]\$component\.id -eq "herrgotts-h3-infinite-v121"/);
  assert.match(installer, /motion-context-superseded-/);
  assert.match(installer, /Move-Item -LiteralPath \$motionContextBackup -Destination \$motionContext/);
});

test("long-video completion recovers the newest FINAL mp4 from the exact chain folder", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prism-h3-long-video-output-"));
  const chainId = "hg-1786933889718-75a1b384";
  const folder = path.join(root, "video", "long", chainId);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "segment.mp4"), "segment");
  fs.writeFileSync(path.join(folder, "FINAL_first_00001_.mp4"), "first");
  fs.writeFileSync(path.join(folder, "FINAL_latest_00002_.mp4"), "latest");
  const first = path.join(folder, "FINAL_first_00001_.mp4");
  const latest = path.join(folder, "FINAL_latest_00002_.mp4");
  fs.utimesSync(first, new Date(1_000), new Date(1_000));
  fs.utimesSync(latest, new Date(2_000), new Date(2_000));

  try {
    assert.deepEqual(findLongVideoOutput([root, root], chainId), {
      filename: "FINAL_latest_00002_.mp4",
      subfolder: `video/long/${chainId}`,
      type: "output",
      outputDirectory: path.resolve(root),
      size: 6,
      mtimeMs: 2_000,
    });
    assert.equal(findLongVideoOutput([root], "hg-missing"), null);
    assert.throws(() => findLongVideoOutput([root], "../escape"), /任务编号无效/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("long-video project scan restores a legacy final and keeps its segments grouped", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prism-h3-long-video-project-"));
  const chainId = "hg-1788271655767-c15a324e";
  const folder = path.join(root, "video", "long", chainId);
  fs.mkdirSync(folder, { recursive: true });
  for (let index = 1; index <= 4; index += 1) {
    fs.writeFileSync(path.join(folder, `S${String(index).padStart(2, "0")}_月面温室_00001_.mp4`), `segment-${index}`);
  }
  fs.writeFileSync(path.join(folder, "FINAL_月面温室_00001_.mp4"), "final-video");
  try {
    const projects = scanLongVideoProjects([root]);
    assert.equal(projects.length, 1);
    assert.equal(projects[0].chainId, chainId);
    assert.equal(projects[0].title, "月面温室");
    assert.equal(projects[0].status, "success");
    assert.equal(projects[0].segmentCount, 4);
    assert.equal(projects[0].segments.length, 4);
    assert.equal(projects[0].finalMedia.filename, "FINAL_月面温室_00001_.mp4");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("long-video project merge preserves prompts while disk recovery supplies missing media", () => {
  const chainId = "hg-ledger-001";
  const merged = mergeLongVideoProjects([{
    id: chainId,
    chainId,
    title: "持久化项目",
    status: "failed",
    segmentCount: 2,
    segments: [
      { index: 1, id: "s1", prompt: "第一段提示词", seconds: 4, status: "success" },
      { index: 2, id: "s2", prompt: "第二段提示词", seconds: 4, status: "error" },
    ],
    references: [],
    createdAt: 100,
    updatedAt: 200,
  }], [{
    id: chainId,
    chainId,
    title: "磁盘项目",
    status: "success",
    segmentCount: 2,
    segments: [{ index: 1, status: "success", media: { filename: "S01.mp4", subfolder: `video/long/${chainId}`, type: "output" } }],
    finalMedia: { filename: "FINAL.mp4", subfolder: `video/long/${chainId}`, type: "output" },
    references: [],
    createdAt: 150,
    updatedAt: 300,
    recovered: true,
  }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].status, "success");
  assert.equal(merged[0].segments[0].prompt, "第一段提示词");
  assert.equal(merged[0].segments[0].media.filename, "S01.mp4");
  assert.equal(merged[0].segments[1].prompt, "第二段提示词");
  assert.equal(merged[0].finalMedia.filename, "FINAL.mp4");
});

test("Turbo Ref2VA counts original video audio as a temporal reference", async () => {
  const turboNode = await readFile("E:/AI/ComfyUI-H3/ComfyUI/custom_nodes/ComfyUI-MiniMax-H3-Turbo/__init__.py", "utf8");
  assert.match(turboNode, /kind"\) in \("image", "video", "video_audio"\)/);
  assert.match(turboNode, /kind"\) in \("audio", "video_audio"\)/);
});

test("audio-conditioned Herrgotts candidate keeps native keyframes outside Ref2VA reference blocks", async () => {
  const source = await readFile(
    "packaging/deliverables/herrgotts-h3-infinite-v121-20260816/Herrgotts-H3-Infinite-Continuation-Suite/audio_lipsync_nodes.py",
    "utf8",
  );
  assert.match(source, /H3ContinuousAudioStartV12/);
  assert.match(source, /H3ContinuousAudioContinueV12/);
  assert.match(source, /reference_audio/);
  assert.match(source, /previous_audio_source_start_frame/);
  assert.match(source, /minimax_keyframes/);
  assert.match(source, /minimax_ref_items=\[\{"type": "audio"\}\]/);
  assert.match(source, /previous_frame_count - int\(ignored_tail\) - int\(actual_context_frames\)/);
});

test("Herrgotts delivery source accepts optional anchors and every explicitly batched Qwen reference", async () => {
  const source = await readFile(
    "packaging/deliverables/herrgotts-h3-infinite-v121-20260816/Herrgotts-H3-Infinite-Continuation-Suite/nodes.py",
    "utf8",
  );
  assert.match(source, /def _prepare_qwen_reference_images/);
  assert.match(source, /for item in image:/);
  assert.match(source, /minimax_ref_items=\[\{"type": "image", "data": ref\} for ref in refs\]/);
  assert.match(source, /first_frame=None, last_frame=None/);
});

test("audio-conditioned Herrgotts patch merges keyframe and Ref2VA video latents", async () => {
  const source = await readFile(
    "packaging/deliverables/herrgotts-h3-infinite-v121-20260816/Herrgotts-H3-Infinite-Continuation-Suite/patches/comfyui-h3-keyframe-ref-merge.patch",
    "utf8",
  );
  assert.match(source, /payload\.get\("cond_video_latents", \[\]\)/);
  assert.match(source, /\+ \[r\["latent"\] for r in refs if "latent" in r\]/);
  assert.doesNotMatch(source, /^\+\s+payload\["cond_video_latents"\] = \[r\["latent"\]/m);
});

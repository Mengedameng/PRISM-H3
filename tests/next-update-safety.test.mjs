import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { historyDurationSeconds, normalizeHistoryRecords, paginateHistoryItems } from "../lib/h3-history.ts";
import { reconcileQueueHistory } from "../lib/h3-queue-history.ts";
import { previewQueueOrder } from "../lib/h3-queue-order.ts";

const actions = await readFile(new URL("../app/api/actions/route.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
const main = await readFile(new URL("../electron/main.cjs", import.meta.url), "utf8");
const historyRoute = await readFile(new URL("../app/api/history/route.ts", import.meta.url), "utf8");
const longVideoOutput = await readFile(new URL("../electron/long-video-output.cjs", import.meta.url), "utf8");
const installer = await readFile(new URL("../packaging/installer/PRISM-H3-InstallEngine.ps1", import.meta.url), "utf8");
const queueControl = await readFile(new URL("../tools/prism-queue-control/PRISM-H3-Queue-Control/reorder.py", import.meta.url), "utf8");
const queueControlRoute = await readFile(new URL("../tools/prism-queue-control/PRISM-H3-Queue-Control/__init__.py", import.meta.url), "utf8");

test("running cancellation is prompt-scoped and only confirms after the queue releases it", () => {
  assert.match(actions, /prompt_id: promptId/);
  assert.match(actions, /queuePromptIds\(before, "queue_running"\)\.includes\(promptId\)/);
  assert.match(actions, /confirmed: true, promptId/);
  assert.match(actions, /状态确认前不会标记为已取消/);
  assert.match(page, /正在取消，等待后端确认任务退出/);
  assert.match(page, /markTasksCancelled\(affectedIds\)/);
});

test("pending cancellation and queue clearing confirm backend exit before updating history", () => {
  assert.match(actions, /queuePromptIds\(before, "queue_pending"\)\.includes\(promptId\)/);
  assert.match(actions, /waitForQueueExit\(\[promptId\]\)/);
  assert.match(actions, /waitForQueueExit\(promptIds\)/);
  assert.match(actions, /仍有等待任务未退出/);
  assert.match(page, /Array\.isArray\(result\.promptIds\)/);
});

test("waiting queue reorder preserves prompts and exposes all four controls", () => {
  assert.match(actions, /body\.action === "reorder-pending"/);
  assert.match(actions, /comfyFetch\("\/prism\/queue\/reorder"/);
  assert.match(actions, /samePromptIds\(confirmedPromptIds, promptIds\)/);
  assert.doesNotMatch(queueControlRoute, /\/prompt/);
  assert.doesNotMatch(queueControlRoute, /delete_queue_item|wipe_queue/);
  assert.match(queueControlRoute, /with prompt_queue\.mutex/);
  assert.match(queueControl, /priorities = \[item\[0\] for item in current_items\]/);
  assert.match(queueControl, /\(priority, \*item\[1:\]\)/);
  assert.match(page, />置顶<\/button>/);
  assert.match(page, />上移<\/button>/);
  assert.match(page, />下移<\/button>/);
  assert.match(page, /draggable=\{queueState === "pending" && !queueBusy\}/);
});

test("queue drag preview moves into a stable before or after slot", () => {
  assert.deepEqual(previewQueueOrder(["a", "b", "c"], "a", "b", true), ["b", "a", "c"]);
  assert.deepEqual(previewQueueOrder(["b", "a", "c"], "a", "b", true), ["b", "a", "c"]);
  assert.deepEqual(previewQueueOrder(["b", "a", "c"], "c", "a", false), ["b", "c", "a"]);
  assert.deepEqual(previewQueueOrder(["a", "b"], "missing", "b", false), ["a", "b"]);
  assert.match(page, /queue-drag-preview/);
  assert.match(styles, /松开放到这里/);
  assert.match(page, /element\.animate/);
});

test("queue history follows live backend state and retires orphaned records", () => {
  const base = {
    promptId: "queued-prompt",
    status: "queued",
    completed: false,
    startedAt: 1_000,
    completedAt: 0,
    error: "",
  };
  const running = reconcileQueueHistory([base], {
    runningPromptIds: [base.promptId],
    pendingPromptIds: [],
    backendHistoryPromptIds: [],
    now: 2_000,
    orphanGraceMs: 100,
  });
  assert.equal(running[0].status, "running");
  const orphaned = reconcileQueueHistory([base], {
    runningPromptIds: [],
    pendingPromptIds: [],
    backendHistoryPromptIds: [],
    now: 2_000,
    orphanGraceMs: 100,
  });
  assert.equal(orphaned[0].status, "error");
  assert.equal(orphaned[0].completed, true);
  assert.match(orphaned[0].error, /不在后端队列/);
  const unavailableHistory = reconcileQueueHistory([base], {
    runningPromptIds: [],
    pendingPromptIds: [],
    backendHistoryPromptIds: [],
    backendHistoryAvailable: false,
    now: 2_000,
    orphanGraceMs: 100,
  });
  assert.equal(unavailableHistory[0].status, "queued");
  assert.match(page, /running \? "取消生成" : "取消排队"/);
});

test("incomplete persisted history is normalized without dropping successful videos", () => {
  const records = normalizeHistoryRecords([
    {
      promptId: "incomplete-success",
      status: "success",
      filename: "MiniMax_H3_00001_.mp4",
      seconds: null,
      width: null,
      height: null,
      frames: null,
      references: [null, { filename: "first.png", subfolder: "", type: "input", label: "首帧", kind: "image" }],
      outputVariants: [null],
    },
    { promptId: "frames-only", seconds: "", frames: 362, references: [] },
  ]);
  assert.equal(records.length, 2);
  assert.equal(records[0].seconds, 0);
  assert.equal(records[0].width, 0);
  assert.equal(records[0].height, 0);
  assert.equal(records[0].references.length, 1);
  assert.deepEqual(records[0].outputVariants, []);
  assert.equal(records[1].seconds, 362 / 24);
  assert.equal(historyDurationSeconds(null, 124), 124 / 24);
  assert.match(page, /historyDurationLabel\(item/);
  assert.doesNotMatch(page, /item\.seconds\.toFixed\(2\)/);
});

test("generation history keeps 500 records and paginates media cards in groups of 20", () => {
  const records = Array.from({ length: 45 }, (_, index) => ({ id: index + 1 }));
  assert.deepEqual(paginateHistoryItems(records, 1, 20).items.map((item) => item.id), Array.from({ length: 20 }, (_, index) => index + 1));
  assert.deepEqual(paginateHistoryItems(records, 2, 20).items.map((item) => item.id), Array.from({ length: 20 }, (_, index) => index + 21));
  assert.deepEqual(paginateHistoryItems(records, 3, 20).items.map((item) => item.id), [41, 42, 43, 44, 45]);
  assert.equal(paginateHistoryItems(records, 99, 20).page, 3);
  assert.equal(paginateHistoryItems(records, 99, 20).totalPages, 3);
  assert.match(page, /HISTORY_MAX_ITEMS = 500/);
  assert.match(page, /HISTORY_PAGE_SIZE = 20/);
  assert.match(page, /visibleRegularHistory\.map/);
  assert.match(page, /visibleLongVideoProjects\.map/);
  assert.match(page, /第 \{page\} \/ \{totalPages\} 页/);
  assert.match(historyRoute, /HISTORY_BACKEND_SCAN_LIMIT = 200/);
  assert.match(historyRoute, /slice\(0, HISTORY_BACKEND_SCAN_LIMIT\)/);
  assert.match(main, /PERSISTENT_HISTORY_LIMIT = 500/);
  assert.match(main, /slice\(0, PERSISTENT_HISTORY_LIMIT\)/);
  assert.match(longVideoOutput, /LONG_VIDEO_PROJECT_LIMIT = 200/);
  assert.match(longVideoOutput, /slice\(0, LONG_VIDEO_PROJECT_LIMIT\)/);
});

test("machine-code diagnostics expose the selected source and read failures without raw identifiers", () => {
  assert.match(main, /sourceType/);
  assert.match(main, /availableSources/);
  assert.match(main, /failures: sources\.failures/);
  assert.doesNotMatch(main, /diagnostics:\s*\{[^}]*productUuid:/s);
});

test("installer hash progress reports current split, bytes, speed and duration", () => {
  assert.match(installer, /正在校验分卷/);
  assert.match(installer, /filePercent/);
  assert.match(installer, /doneGiB/);
  assert.match(installer, /speedMiB/);
  assert.match(installer, /fileElapsed/);
  assert.match(installer, /TransformFinalBlock/);
});

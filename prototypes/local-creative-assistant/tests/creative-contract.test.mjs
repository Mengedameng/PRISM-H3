import test from "node:test";
import assert from "node:assert/strict";
import { allocateTimeRanges, extractSourceEvents, formatOutlineReadable, validateAndFinalizeOutline } from "../src/creative-contract.mjs";

const sourceEvents = ["飞机从航母上起飞", "故障", "跳伞", "落水", "水面有鲨鱼"];

test("extracts a fixed event chain from concise Chinese input", () => {
  assert.deepEqual(extractSourceEvents("飞机从航母上起飞，故障，跳伞，落水，水面有鲨鱼"), sourceEvents);
});

test("allocates the complete target duration deterministically", () => {
  assert.deepEqual(allocateTimeRanges(30, 5), ["00:00–00:06", "00:06–00:12", "00:12–00:18", "00:18–00:24", "00:24–00:30"]);
});

test("finalizes a faithful outline without exposing raw JSON", () => {
  const value = validateAndFinalizeOutline({
    title: "海上危机",
    logline: "飞行员迫降海面后发现鲨鱼逼近。",
    theme: "求生",
    characters: ["飞行员"],
    source_event_chain: sourceEvents,
    beat_expansions: sourceEvents.map((event) => `${event}的可见动作细节。`),
    ending: "鲨鱼背鳍逐渐靠近，画面结束。",
    added_elements: [],
  }, { sourceEvents, creativity: "faithful", durationSeconds: 30 });
  const readable = formatOutlineReadable(value);
  assert.match(readable, /创作强度：忠实扩写/);
  assert.match(readable, /00:24–00:30｜水面有鲨鱼/);
  assert.match(readable, /新增元素：无/);
  assert.doesNotMatch(readable, /"source_event_chain"/);
});

test("rejects changed event order and faithful additions", () => {
  const base = {
    title: "测试", logline: "测试", theme: "测试", characters: ["飞行员"],
    source_event_chain: sourceEvents, beat_expansions: sourceEvents.map(() => "动作细节"), ending: "结束", added_elements: [],
  };
  assert.throws(() => validateAndFinalizeOutline({ ...base, source_event_chain: [...sourceEvents].reverse() }, { sourceEvents, creativity: "faithful", durationSeconds: 30 }), /没有按原文保留/);
  assert.throws(() => validateAndFinalizeOutline({ ...base, added_elements: ["航母沉没"] }, { sourceEvents, creativity: "faithful", durationSeconds: 30 }), /不允许新增重大事件/);
});

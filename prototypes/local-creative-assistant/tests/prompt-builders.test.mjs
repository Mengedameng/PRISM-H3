import test from "node:test";
import assert from "node:assert/strict";
import { buildChineseH3DraftRequest, buildCreativeRequest, buildH3Request } from "../src/prompt-builders.mjs";

test("storyboard schema never asks the model to choose an H3 mode", () => {
  const request = buildCreativeRequest("storyboard", "测试故事", 30);
  const shotProperties = request.response_format.json_schema.schema.properties.shots.items.properties;
  assert.equal(Object.hasOwn(shotProperties, "h3_mode"), false);
});

test("faithful outline pins source events and forbids declared additions", () => {
  const sourceEvents = ["起飞", "故障", "跳伞"];
  const request = buildCreativeRequest("outline", "起飞，故障，跳伞", 30, { creativity: "faithful", sourceEvents });
  assert.equal(request.response_format.json_schema.schema.properties.added_elements.maxItems, 0);
  assert.match(request.messages[1].content, /1\. 起飞\n2\. 故障\n3\. 跳伞/);
  assert.match(request.messages[0].content, /Do not merge, omit, reorder, or replace source events/);
});

test("base H3 schema pins mode to the user selection", () => {
  const request = buildH3Request({ mode: "I2VA", input: "测试镜头", durationSeconds: 5 });
  assert.deepEqual(request.response_format.json_schema.schema.properties.mode.enum, ["I2VA"]);
});

test("Ref2VA uses its six-field schema", () => {
  const request = buildH3Request({ mode: "Ref2VA", input: "测试镜头", durationSeconds: 5, referenceNotes: "Picture 1 is a character reference." });
  assert.deepEqual(request.response_format.json_schema.schema.required, [
    "subject_definitions", "summary", "retention_analysis", "detailed_description", "overall_soundscape", "non_diegetic_music",
  ]);
  assert.match(request.messages[0].content, /keyframe completion, reference generation, video editing/);
  assert.match(request.messages[0].content, /<d>\[Language\]/);
});

test("Chinese H3 draft stage uses five Chinese production sections before conversion", () => {
  const request = buildChineseH3DraftRequest({ mode: "FL2VA", input: "从首帧连续过渡到尾帧", durationSeconds: 5 });
  assert.deepEqual(request.response_format.json_schema.schema.required, [
    "mode", "basic_setting", "sound_policy", "visual_style", "execution", "negative_terms",
  ]);
  assert.match(request.messages[0].content, /中文视频提示词草稿/);
  assert.match(request.messages[0].content, /不要输出英文H3字段名/);
});

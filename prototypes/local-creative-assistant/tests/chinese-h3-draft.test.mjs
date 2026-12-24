import test from "node:test";
import assert from "node:assert/strict";
import { formatChineseH3Draft, validateChineseH3Draft } from "../src/chinese-h3-draft.mjs";

const draft = {
  mode: "T2VA",
  basic_setting: "生成一段五秒的电影质感视频，主体是一只深夜工作的橘猫。",
  sound_policy: "无背景音乐，无对白，无旁白；保留环境声与动作同步声。",
  visual_style: "深夜暖色台灯，低调曝光，写实毛发与电影级浅景深。",
  execution: "镜头基准为中景缓慢小幅推近。0至1.5秒橘猫快速敲键盘；1.5至2秒红色错误提示弹出并响起提示音；2至3.5秒橘猫停止敲击并盯住屏幕；3.5至5秒橘猫叹气后把脸埋进前爪。",
  negative_terms: "动作顺序错误，提示音不同步，猫继续敲键盘，镜头突变，多余角色，文字乱码。",
};

test("validates and formats a Chinese five-section H3 draft", () => {
  assert.equal(validateChineseH3Draft(draft, "T2VA"), true);
  const readable = formatChineseH3Draft(draft, { mode: "T2VA", durationSeconds: 5 });
  assert.match(readable, /生成方式：文生视频/);
  assert.match(readable, /1\. 基础设定/);
  assert.match(readable, /5\. 负面词/);
  assert.doesNotMatch(readable, /integrated_multimodal_description/);
});

test("rejects English content or premature official H3 fields in the Chinese stage", () => {
  assert.throws(() => validateChineseH3Draft({ ...draft, visual_style: "Cinematic lighting" }, "T2VA"), /必须使用中文/);
  assert.throws(() => validateChineseH3Draft({ ...draft, execution: "中文说明 integrated_multimodal_description: hidden" }, "T2VA"), /不得提前输出英文H3字段/);
});

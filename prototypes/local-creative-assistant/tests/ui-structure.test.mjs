import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const html = fs.readFileSync(path.resolve("public/index.html"), "utf8");
const app = fs.readFileSync(path.resolve("public/app.js"), "utf8");

test("separates script creation from video prompt writing at the top level", () => {
  assert.match(html, /data-workspace="creative"[\s\S]*剧本创作/);
  assert.match(html, /data-workspace="h3"[\s\S]*视频提示词/);
  assert.doesNotMatch(html, /想法 → 故事概要/);
  assert.doesNotMatch(html, /内容 → 中文视频提示词/);
});

test("presents outline script and storyboard as ordered creation steps", () => {
  assert.match(html, /第一步：故事概要/);
  assert.match(html, /第二步：短剧本/);
  assert.match(html, /第三步：分镜/);
  assert.match(app, /setWorkspace/);
  assert.match(app, /syncCreativeStage/);
});

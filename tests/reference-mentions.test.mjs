import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

const source = fs.readFileSync(path.resolve("lib/reference-mentions.ts"), "utf8");
const mentions = await import(new URL(`../lib/reference-mentions.ts?test=${Date.now()}`, import.meta.url));

test("reference mention helpers keep friendly image, video and audio syntax separate from H3 tags", () => {
  assert.match(source, /Picture: "图片"/);
  assert.match(source, /Video: "视频"/);
  assert.match(source, /Audio: "音频"/);
  assert.match(source, /compileReferenceMentions/);
  assert.match(source, /remapPictureReferences/);
  assert.match(source, /remapReferenceMentions/);
  assert.match(source, /nextIndexByOldIndex/);
  assert.match(source, /findReferenceMention/);
  assert.match(source, /completedMention/);
  assert.match(source, /if \(completedMention\) return null/);
  assert.doesNotMatch(source, /\[\\s\\n,，。；;：:\]\$\/\.test\(previous\)/);
});

test("completed references stay closed when typing continues or the cursor returns to their end", () => {
  assert.deepEqual(mentions.findReferenceMention("正文@图", 4), { start: 2, end: 4, query: "图" });
  assert.deepEqual(mentions.findReferenceMention("@视频", 3), { start: 0, end: 3, query: "视频" });
  assert.equal(mentions.findReferenceMention("@图片1", 4), null);
  assert.equal(mentions.findReferenceMention("@图片1继续写", 7), null);
  assert.equal(mentions.findReferenceMention("@视频2more", 8), null);
  assert.equal(mentions.findReferenceMention("@音频3", 4), null);
  assert.equal(mentions.findReferenceMention("foo@bar", 7), null);
});

test("long-video picture mentions select only referenced assets and remap them locally", () => {
  assert.deepEqual(
    mentions.compileSelectedPictureMentions("先看@图片3，再由@图片1入场，最后回到@图片3", 3),
    { prompt: "先看<Picture 1>，再由<Picture 2>入场，最后回到<Picture 1>", indexes: [3, 1] },
  );
  assert.deepEqual(mentions.compileSelectedPictureMentions("不调用参考图", 3), { prompt: "不调用参考图", indexes: [] });
  assert.throws(() => mentions.compileSelectedPictureMentions("调用@图片4", 3), /当前只有3张参考图/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [workflow, route, history, page, desktopMain, preload] = await Promise.all([
  readFile(new URL("../lib/h3-workflow.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/generate/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/history/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../electron/main.cjs", import.meta.url), "utf8"),
  readFile(new URL("../electron/preload.cjs", import.meta.url), "utf8"),
]);

test("imports local safetensors into a dedicated preserved user model area", () => {
  assert.match(desktopMain, /filters: \[\{ name: "Safetensors LoRA", extensions: \["safetensors"\] \}\]/);
  assert.match(desktopMain, /path\.join\(loraRoot, "PRISM_USER"\)/);
  assert.match(desktopMain, /fs\.promises\.copyFile\(source, target, fs\.constants\.COPYFILE_EXCL\)/);
  assert.match(desktopMain, /sha256File\(source\)/);
  assert.match(desktopMain, /custom-loras\.json/);
  assert.doesNotMatch(desktopMain, /unlinkSync\(source\)|rmSync\(source/);
});

test("classifies clear H3 headers while rejecting other families and quarantining unknown files", () => {
  assert.match(desktopMain, /minimax-h3/);
  assert.match(desktopMain, /diffusion_model\\\.blocks/);
  assert.match(desktopMain, /"flux".*"sdxl".*"stable-diffusion".*"wan2"/s);
  assert.match(desktopMain, /status: "rejected"/);
  assert.match(desktopMain, /status: "pending"/);
  assert.match(desktopMain, /暂不允许用于生成/);
});

test("exposes import, update and recoverable deletion only through the desktop bridge", () => {
  assert.match(desktopMain, /desktop:list-custom-loras/);
  assert.match(desktopMain, /desktop:import-custom-lora/);
  assert.match(desktopMain, /desktop:update-custom-lora/);
  assert.match(desktopMain, /desktop:delete-custom-lora/);
  assert.match(desktopMain, /shell\.trashItem\(target\)/);
  assert.match(preload, /listCustomLoras/);
  assert.match(preload, /importCustomLora/);
  assert.match(preload, /updateCustomLora/);
  assert.match(preload, /deleteCustomLora/);
});

test("chains multiple user LoRAs before native or Turbo acceleration and blocks unverified combinations", () => {
  const customNodes = workflow.indexOf("customLoras.forEach");
  const turboNode = workflow.indexOf('workflow["31"]', customNodes);
  assert.ok(customNodes > 0 && turboNode > customNodes, "多个用户 LoRA 应按顺序先于 Turbo 节点接入模型链");
  assert.match(workflow, /modelLink = link\(nodeId\)/);
  assert.match(route, /customLoras\.length > 32/);
  assert.match(route, /同一个自定义 LoRA 不能重复叠加/);
  assert.match(workflow, /class_type: "LoraLoaderModelOnly"/);
  assert.match(workflow, /model: modelLink/);
  assert.match(route, /normalizedName\.startsWith\("prism_user\/"\)/);
  assert.match(route, /暂未开放与 LightX2V 叠加/);
  assert.match(route, /当前 GGUF 运行档暂未开放自定义 LoRA/);
  assert.match(route, /暂未开放用于 Herrgotts 长视频/);
  assert.match(route, /目标分支与当前生成模式不匹配/);
  assert.match(route, /capabilities\.models\.loras\.some/);
});

test("shows selection strength trigger words and history traceability without quality promises", () => {
  assert.match(page, /我的 LoRA/);
  assert.match(page, /风格 LoRA/);
  assert.match(page, /人物 \/ 主体 LoRA/);
  assert.match(page, /加入触发词/);
  assert.match(page, /强度 \{item\.strength\.toFixed\(2\)\}/);
  assert.match(page, /当前叠加 \{effectiveCustomLoras\.length\} 个/);
  assert.match(page, /删除文件/);
  assert.match(history, /findUserLoras/);
  assert.match(history, /customLoras:/);
  assert.doesNotMatch(page, /保证提升|一定更好|万能增强/);
});

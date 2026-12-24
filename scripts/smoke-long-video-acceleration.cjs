/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("playwright");

async function main() {
  const root = path.resolve(__dirname, "..");
  const executablePath = path.join(root, "release", "win-unpacked", "PRISM H3 控制台.exe");
  const outputPath = path.join(root, "tmp", "long-video-prompt-guide-v0430.png");
  const isolatedUserData = path.join(root, ".isolated-packaged-test", `long-video-acceleration-${Date.now()}`);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.mkdirSync(isolatedUserData, { recursive: true });
  const app = await electron.launch({ executablePath, args: [`--user-data-dir=${isolatedUserData}`], timeout: 45000 });
  try {
    const window = await app.firstWindow({ timeout: 45000 });
    await window.waitForLoadState("domcontentloaded");
    await window.setViewportSize({ width: 1500, height: 980 });
    await window.locator(".app-shell").waitFor({ state: "visible", timeout: 45000 });
    await window.getByRole("button", { name: /无缝长视频/ }).click();
    await window.getByRole("heading", { name: "无缝长视频导演台（测试）" }).waitFor({ state: "visible" });
    const selector = window.locator("label").filter({ hasText: "加速路线" }).locator("select");
    const labels = await selector.locator("option").allTextContents();
    for (const expected of ["原生步数", "Turbo v4", "LightX2V 8步 544p", "LightX2V 4步 768p"]) {
      if (!labels.some((label) => label.includes(expected))) throw new Error(`缺少加速路线：${expected}`);
    }
    if (labels.some((label) => label.includes("实验"))) throw new Error("加速路线不应显示实验标签");
    if (await window.getByRole("button", { name: "自动估算段数并拆分" }).count()) throw new Error("不可靠的自动拆分入口仍然存在");
    await window.getByText("提示词怎么写？查看四段中文示例").click();
    await window.getByText("每一段都要填写一份独立完整的提示词。").waitFor({ state: "visible" });
    for (const expected of ["S01 陨石撞击，温室断电", "S02 能源模块烧毁，门外敲击", "S03 顾航进入，交出能源核心", "S04 恢复能源，幼苗苏醒"]) {
      await window.getByText(expected).waitFor({ state: "visible" });
    }
    await window.getByRole("button", { name: "打开“四段月面温室”中文提示词示例" }).waitFor({ state: "visible" });
    await window.locator(".long-video-panel").screenshot({ path: outputPath });
    console.log(`LONG_VIDEO_PROMPT_GUIDE_SMOKE_OK=${outputPath}`);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

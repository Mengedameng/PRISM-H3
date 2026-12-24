/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("playwright");

async function main() {
  const root = path.resolve(__dirname, "..");
  const executablePath = path.join(root, "release", "win-unpacked", "PRISM H3 控制台.exe");
  const outputPath = path.join(root, "tmp", "picture-mention-v0426.png");
  const isolatedUserData = path.join(root, ".isolated-packaged-test", `picture-mention-user-data-${Date.now()}`);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.mkdirSync(isolatedUserData, { recursive: true });
  const app = await electron.launch({ executablePath, args: [`--user-data-dir=${isolatedUserData}`], timeout: 45000 });
  try {
    const window = await app.firstWindow({ timeout: 45000 });
    await window.waitForLoadState("domcontentloaded");
    await window.setViewportSize({ width: 1500, height: 980 });
    await window.locator(".app-shell").waitFor({ state: "visible", timeout: 45000 });
    await window.locator(".mode-card").filter({ hasText: "全能参考" }).click();
    await window.locator("#reference-images-input").setInputFiles([
      path.join(root, "electron", "assets", "PRISM-H3-icon.png"),
      path.join(root, "docs", "manual", "screenshots", "01-console-home.png"),
    ]);
    await window.locator(".reference-card").nth(1).waitFor({ state: "visible", timeout: 15000 });
    await window.locator("#prompt").fill("");
    await window.locator("#prompt").fill("主体外观直接参考@");
    const menu = window.locator(".picture-mention-menu");
    await menu.waitFor({ state: "visible" });
    const options = menu.getByRole("option");
    if (await options.count() !== 2) throw new Error("中文正文后直接@没有显示两张参考图片");
    await window.locator(".main-panel").screenshot({ path: outputPath });
    await options.nth(1).click();
    if (!(await window.locator("#prompt").inputValue()).includes("@图片2")) throw new Error("没有插入 @图片2");
    await window.getByRole("button", { name: "参考图 2 前移" }).click();
    if (!(await window.locator("#prompt").inputValue()).includes("@图片1")) throw new Error("图片换序后引用编号没有同步");
    console.log(`PICTURE_MENTION_SMOKE_OK=${outputPath}`);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

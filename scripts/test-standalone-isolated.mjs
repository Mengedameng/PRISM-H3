import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRuntime = path.join(projectRoot, "dist", "standalone");
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "h3-client-isolated-"));
const isolatedRuntime = path.join(temporaryRoot, "app-dist", "standalone");

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

await cp(sourceRuntime, isolatedRuntime, { recursive: true, force: true });
const port = await freePort();
let output = "";
let exited = false;
const child = spawn(process.execPath, [path.join(isolatedRuntime, "server.js")], {
  cwd: path.join(temporaryRoot, "app-dist"),
  env: {
    ...process.env,
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    COMFY_URL: "http://127.0.0.1:65534",
  },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (chunk) => { output += chunk.toString(); });
child.stderr.on("data", (chunk) => { output += chunk.toString(); });
child.once("exit", () => { exited = true; });

try {
  let pageResponse;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && !pageResponse) {
    if (exited) throw new Error(`隔离运行时提前退出：\n${output}`);
    try {
      pageResponse = await fetch(`http://127.0.0.1:${port}/`);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  assert.ok(pageResponse, `隔离运行时启动超时：\n${output}`);
  assert.equal(pageResponse.status, 200);
  assert.match(await pageResponse.text(), /PRISM H3 控制台/);

  const statusResponse = await fetch(`http://127.0.0.1:${port}/api/status`);
  assert.equal(statusResponse.status, 200, `状态接口无法加载：\n${output}`);
  const status = await statusResponse.json();
  assert.equal(status.online, false);
  console.log(`[desktop] isolated standalone passed on 127.0.0.1:${port}`);
} finally {
  if (!exited) child.kill();
  await new Promise((resolve) => setTimeout(resolve, 300));
  await rm(temporaryRoot, { recursive: true, force: true });
}

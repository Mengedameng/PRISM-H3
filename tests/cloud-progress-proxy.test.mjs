import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { WebSocketServer } from "ws";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

test("standalone cloud progress endpoint relays ComfyUI websocket JSON as SSE", async () => {
  const comfyPort = await freePort();
  const webSocketServer = new WebSocketServer({ port: comfyPort, host: "127.0.0.1" });
  await new Promise((resolve) => webSocketServer.once("listening", resolve));
  const prismPort = await freePort();
  const expected = { type: "progress", data: { prompt_id: "proxy-test", node: "13", value: 2, max: 6 } };
  webSocketServer.on("connection", (socket, request) => {
    assert.match(request.url || "", /^\/ws\?clientId=h3-local-console$/);
    socket.send(JSON.stringify(expected));
    socket.close();
  });

  let output = "";
  const child = spawn(process.execPath, [path.join(projectRoot, "dist", "standalone", "server.js")], {
    cwd: path.join(projectRoot, "dist", "standalone"),
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: String(prismPort),
      COMFY_URL: `http://127.0.0.1:${comfyPort}`,
      PRISM_H3_BROWSER_COMFY_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.on("data", (chunk) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk) => { output += chunk.toString(); });

  try {
    let response;
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && !response) {
      response = await fetch(`http://127.0.0.1:${prismPort}/api/progress`).catch(() => null);
      if (!response) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.ok(response?.ok, `progress SSE endpoint did not start on ${prismPort}:\n${output}`);
    assert.match(response.headers.get("content-type") || "", /text\/event-stream/);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let body = "";
    for (let attempt = 0; attempt < 10 && !body.includes(JSON.stringify(expected)); attempt += 1) {
      const chunk = await reader.read();
      if (chunk.done) break;
      body += decoder.decode(chunk.value, { stream: true });
    }
    assert.match(body, /: connected/);
    assert.match(body, new RegExp(JSON.stringify(expected).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    await reader.cancel();
  } finally {
    child.kill();
    await new Promise((resolve) => webSocketServer.close(resolve));
  }
});

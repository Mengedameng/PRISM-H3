import assert from "node:assert/strict";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

function freePort() {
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

test("desktop standalone runtime supports an embedded HTTP server", async () => {
  const previousMode = process.env.PRISM_H3_EMBEDDED_SERVER;
  const previousComfy = process.env.COMFY_URL;
  const port = await freePort();
  let server;
  try {
    process.env.PRISM_H3_EMBEDDED_SERVER = "1";
    process.env.COMFY_URL = "http://127.0.0.1:65534";
    const runtimePath = path.resolve("dist", "standalone", "server.js");
    const runtime = await import(`${pathToFileURL(runtimePath).href}?embedded-test=${Date.now()}`);
    assert.equal(typeof runtime.startPrismStandaloneServer, "function");
    const started = await runtime.startPrismStandaloneServer({ port, host: "127.0.0.1" });
    server = started.server;
    const response = await fetch(`http://127.0.0.1:${started.port}/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /PRISM H3 控制台/);

    // The retired worker-style desktop route stopped at 100 MiB before this API
    // handler. Reaching the deliberately unavailable ComfyUI proves that the
    // embedded Node runtime accepted and parsed a request beyond that boundary.
    const payload = new Uint8Array(101 * 1024 * 1024);
    payload.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
    const upload = new FormData();
    upload.append("file", new File([payload], "over-100mb.mp4", { type: "video/mp4" }));
    upload.append("kind", "video");
    const uploadResponse = await fetch(`http://127.0.0.1:${started.port}/api/upload`, { method: "POST", body: upload });
    const uploadBody = await uploadResponse.text();
    assert.equal(uploadResponse.status, 500);
    assert.match(uploadBody, /fetch failed/i);
    assert.doesNotMatch(uploadBody, /maximum request body size|104857600/i);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (previousMode === undefined) delete process.env.PRISM_H3_EMBEDDED_SERVER;
    else process.env.PRISM_H3_EMBEDDED_SERVER = previousMode;
    if (previousComfy === undefined) delete process.env.COMFY_URL;
    else process.env.COMFY_URL = previousComfy;
  }
});

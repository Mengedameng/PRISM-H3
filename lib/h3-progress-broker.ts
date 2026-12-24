import { createRequire } from "node:module";
import type { WebSocket as Socket } from "ws";
import { COMFY_URL } from "./comfy";
import { reduceH3Progress, type H3Progress } from "./h3-progress-state";

// One ComfyUI client per H3 server; all workbenches and integration readers share it.
const runtimeRequire = createRequire(import.meta.url.startsWith("file:") ? import.meta.url : `${process.cwd()}/package.json`);
const NodeWebSocket = runtimeRequire(["w", "s"].join("")) as typeof import("ws");
type Broker = { socket?: Socket; records: Map<string, H3Progress>; listeners: Set<(payload: string) => void>; retryAfter: number };
const shared = globalThis as typeof globalThis & { __prismH3ProgressBroker?: Broker };
const broker = shared.__prismH3ProgressBroker ??= { records: new Map(), listeners: new Set(), retryAfter: 0 };

export function ensureH3Progress() {
  if (broker.socket || Date.now() < broker.retryAfter) return;
  const url = new URL(COMFY_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/ws`;
  url.search = new URLSearchParams({ clientId: "h3-local-console" }).toString();
  const socket = new NodeWebSocket(url.toString());
  broker.socket = socket;
  socket.on("message", (data, binary) => {
    if (binary) return;
    const payload = data.toString();
    try {
      const message = JSON.parse(payload);
      const progress = reduceH3Progress(broker.records.get(message.data?.prompt_id), message);
      if (progress) {
        broker.records.set(progress.promptId, progress);
        for (const [id, item] of broker.records) if (Date.now() - item.updatedAt > 3_600_000) broker.records.delete(id);
        while (broker.records.size > 128) broker.records.delete(broker.records.keys().next().value!);
      }
    } catch { return; }
    for (const listener of broker.listeners) listener(payload);
  });
  socket.on("error", () => socket.close());
  socket.on("close", () => {
    if (broker.socket === socket) { broker.socket = undefined; broker.retryAfter = Date.now() + 2_000; }
  });
}

export function h3ProgressSnapshot() {
  ensureH3Progress();
  return { connected: broker.socket?.readyState === 1, items: [...broker.records.values()].filter(item => Date.now() - item.updatedAt < 3_600_000) };
}

export function subscribeH3Progress(listener: (payload: string) => void) {
  broker.listeners.add(listener);
  ensureH3Progress();
  const timer = setInterval(ensureH3Progress, 3_000);
  timer.unref?.();
  return () => { clearInterval(timer); broker.listeners.delete(listener); };
}

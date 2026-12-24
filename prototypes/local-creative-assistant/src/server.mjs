import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { assembleBaseH3, assembleRefH3, normalizeRefIntermediate, validateFinalPrompt } from "./h3-contract.mjs";
import { formatChineseH3Draft } from "./chinese-h3-draft.mjs";
import { extractSourceEvents, formatOutlineReadable, validateAndFinalizeOutline } from "./creative-contract.mjs";
import { callLlama } from "./llama-client.mjs";
import { buildChineseH3DraftRequest, buildCreativeRequest, buildH3Request } from "./prompt-builders.mjs";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const port = Number(process.env.PRISM_ASSISTANT_PORT || 8192);
const defaultEndpoint = process.env.PRISM_LLM_ENDPOINT || "http://127.0.0.1:8191";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function sendJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) throw new Error("Request is too large");
  }
  return JSON.parse(raw || "{}");
}

async function health(endpoint) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_500);
  try {
    const response = await fetch(`${endpoint.replace(/\/$/, "")}/health`, { signal: controller.signal });
    if (!response.ok) return false;
    const value = await response.json();
    return value.status === "ok";
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function handleGenerate(req, res) {
  const body = await readJson(req);
  const task = String(body.task || "");
  const input = String(body.input || "").trim();
  const endpoint = String(body.endpoint || defaultEndpoint).trim();
  const durationSeconds = Number(body.durationSeconds || 5);
  if (!input) return sendJson(res, 400, { error: "请先填写创意或剧本内容。" });
  if (!endpoint.startsWith("http://127.0.0.1:") && !endpoint.startsWith("http://localhost:")) {
    return sendJson(res, 400, { error: "原型只允许连接本机回环地址。" });
  }
  if (!(await health(endpoint))) return sendJson(res, 503, { error: "本地语言模型未运行，或仍在加载。" });

  if (task !== "h3") {
    const creativity = String(body.creativity || "faithful");
    const sourceEvents = task === "outline" ? extractSourceEvents(input) : [];
    const request = buildCreativeRequest(task, input, durationSeconds, { creativity, sourceEvents });
    const result = await callLlama({ endpoint, request });
    if (task === "outline") {
      const structured = validateAndFinalizeOutline(result.content, { sourceEvents, creativity, durationSeconds });
      const readable = formatOutlineReadable(structured);
      return sendJson(res, 200, { task, structured, readable, validated: true, usage: result.usage });
    }
    return sendJson(res, 200, { task, structured: result.content, usage: result.usage });
  }

  const mode = String(body.mode || "T2VA");
  const finalShot = Math.max(1, Number(body.finalShot || 1));
  const referenceNotes = String(body.referenceNotes || "");
  const stage = String(body.stage || "draft");
  if (stage === "draft") {
    const request = buildChineseH3DraftRequest({ mode, input, durationSeconds, referenceNotes });
    const result = await callLlama({ endpoint, request });
    const readable = formatChineseH3Draft(result.content, { mode, durationSeconds, referenceNotes });
    return sendJson(res, 200, { task, stage, mode, structured: result.content, readable, validated: true, usage: result.usage });
  }
  if (stage !== "convert") return sendJson(res, 400, { error: "不支持的提示词处理阶段。" });
  const request = buildH3Request({ mode, input, durationSeconds, referenceNotes });
  const result = await callLlama({ endpoint, request });
  const structured = mode === "Ref2VA" ? normalizeRefIntermediate(result.content, { referenceNotes }) : result.content;
  const prompt = mode === "Ref2VA"
    ? assembleRefH3(structured, { input, referenceNotes })
    : assembleBaseH3({ mode, durationSeconds, finalShot, content: structured, input });
  validateFinalPrompt(mode, prompt, durationSeconds, finalShot);
  return sendJson(res, 200, { task, mode, structured, finalPrompt: prompt, validated: true, usage: result.usage });
}

async function serveStatic(req, res) {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const safe = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, safe);
  if (!file.startsWith(root)) return sendJson(res, 403, { error: "Forbidden" });
  try {
    const content = await readFile(file);
    res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url.startsWith("/api/health")) {
      const endpoint = new URL(req.url, `http://${req.headers.host}`).searchParams.get("endpoint") || defaultEndpoint;
      return sendJson(res, 200, { modelReady: await health(endpoint), endpoint });
    }
    if (req.method === "POST" && req.url === "/api/generate") return await handleGenerate(req, res);
    if (req.method === "GET") return await serveStatic(req, res);
    sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    sendJson(res, 500, { error: error instanceof Error ? error.message : "Unknown error" });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`PRISM H3 local creative assistant prototype: http://127.0.0.1:${port}`);
});

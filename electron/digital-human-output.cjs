/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");

function normalizeTaskId(value) {
  const taskId = String(value || "").trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(taskId)) throw new Error("数字人任务编号无效");
  return taskId;
}

function findDigitalHumanModelOutput(roots, taskIdValue) {
  const taskId = normalizeTaskId(taskIdValue);
  const candidates = [];
  const seen = new Set();
  for (const rootValue of Array.isArray(roots) ? roots : []) {
    if (typeof rootValue !== "string" || !rootValue.trim()) continue;
    const root = path.resolve(rootValue);
    const key = process.platform === "win32" ? root.toLowerCase() : root;
    if (seen.has(key)) continue;
    seen.add(key);
    const folder = path.join(root, "video", "digital-human", taskId);
    if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) continue;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !/^MODEL_(?!REVIEW_).*\.mp4$/i.test(entry.name)) continue;
      const target = path.join(folder, entry.name);
      const stat = fs.statSync(target);
      if (stat.size <= 0) continue;
      candidates.push({ filename: entry.name, subfolder: `video/digital-human/${taskId}`, type: "output", outputDirectory: root, size: stat.size, mtimeMs: stat.mtimeMs });
    }
  }
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs);
  return candidates[0] || null;
}

function findDigitalHumanSegmentReviewOutput(roots, taskIdValue, segmentIndexValue) {
  const taskId = normalizeTaskId(taskIdValue);
  const segmentIndex = Number(segmentIndexValue);
  if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > 64) throw new Error("数字人分段编号无效");
  const prefix = `MODEL_REVIEW_S${String(segmentIndex).padStart(2, "0")}`;
  const candidates = [];
  for (const rootValue of Array.isArray(roots) ? roots : []) {
    if (typeof rootValue !== "string" || !rootValue.trim()) continue;
    const root = path.resolve(rootValue); const folder = path.join(root, "video", "digital-human", taskId);
    if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) continue;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.toLowerCase().endsWith(".mp4")) continue;
      const target = path.join(folder, entry.name); const stat = fs.statSync(target);
      if (stat.size > 0) candidates.push({ filename: entry.name, subfolder: `video/digital-human/${taskId}`, type: "output", outputDirectory: root, size: stat.size, mtimeMs: stat.mtimeMs });
    }
  }
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs);
  return candidates[0] || null;
}

module.exports = { findDigitalHumanModelOutput, findDigitalHumanSegmentReviewOutput, normalizeTaskId };

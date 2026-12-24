/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");
const LONG_VIDEO_PROJECT_LIMIT = 200;

function normalizeChainId(value) {
  const chainId = String(value || "").trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(chainId)) {
    throw new Error("长视频任务编号无效");
  }
  return chainId;
}

function uniqueRoots(roots) {
  const seen = new Set();
  return (Array.isArray(roots) ? roots : []).flatMap((root) => {
    if (typeof root !== "string" || !root.trim()) return [];
    const resolved = path.resolve(root);
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return [];
    seen.add(key);
    return [resolved];
  });
}

function findLongVideoOutput(roots, chainIdValue) {
  const chainId = normalizeChainId(chainIdValue);
  const candidates = [];
  for (const root of uniqueRoots(roots)) {
    const folder = path.join(root, "video", "long", chainId);
    if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) continue;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !/^FINAL_.*\.mp4$/i.test(entry.name)) continue;
      const fullPath = path.join(folder, entry.name);
      const stat = fs.statSync(fullPath);
      if (stat.size <= 0) continue;
      candidates.push({
        filename: entry.name,
        subfolder: `video/long/${chainId}`,
        type: "output",
        outputDirectory: root,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
  }
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs);
  return candidates[0] || null;
}

function mediaFromFile(root, chainId, filename, stat) {
  return {
    filename,
    subfolder: `video/long/${chainId}`,
    type: "output",
    outputDirectory: root,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  };
}

function titleFromFilename(filename) {
  return String(filename || "")
    .replace(/\.mp4$/i, "")
    .replace(/^(?:FINAL|S\d{2})_/, "")
    .replace(/_\d{5}_?$/, "")
    .trim() || "无缝长视频";
}

function scanLongVideoProjects(roots) {
  const projects = [];
  for (const root of uniqueRoots(roots)) {
    const longRoot = path.join(root, "video", "long");
    if (!fs.existsSync(longRoot) || !fs.statSync(longRoot).isDirectory()) continue;
    for (const folderEntry of fs.readdirSync(longRoot, { withFileTypes: true })) {
      if (!folderEntry.isDirectory()) continue;
      let chainId;
      try { chainId = normalizeChainId(folderEntry.name); } catch { continue; }
      const folder = path.join(longRoot, folderEntry.name);
      if (fs.existsSync(path.join(folder, ".prism-long-video-child.json"))) continue;
      const segments = [];
      const finals = [];
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.mp4$/i.test(entry.name)) continue;
        const fullPath = path.join(folder, entry.name);
        const stat = fs.statSync(fullPath);
        if (stat.size <= 0) continue;
        const media = mediaFromFile(root, chainId, entry.name, stat);
        const segmentMatch = entry.name.match(/^S(\d{2})_.*\.mp4$/i);
        if (segmentMatch) {
          segments.push({ index: Number(segmentMatch[1]), status: "success", media });
        } else if (/^FINAL_.*\.mp4$/i.test(entry.name)) {
          finals.push(media);
        }
      }
      segments.sort((left, right) => left.index - right.index || right.media.mtimeMs - left.media.mtimeMs);
      const uniqueSegments = segments.filter((item, index) => index === 0 || segments[index - 1].index !== item.index);
      finals.sort((left, right) => right.mtimeMs - left.mtimeMs);
      const finalMedia = finals[0];
      if (!uniqueSegments.length && !finalMedia) continue;
      const timestamps = [...uniqueSegments.map((item) => item.media.mtimeMs), ...(finalMedia ? [finalMedia.mtimeMs] : [])];
      projects.push({
        id: chainId,
        chainId,
        title: titleFromFilename(finalMedia?.filename || uniqueSegments[0]?.media.filename),
        status: finalMedia ? "success" : "partial",
        segmentCount: uniqueSegments.reduce((maximum, item) => Math.max(maximum, item.index), 0),
        segments: uniqueSegments,
        finalMedia,
        createdAt: Math.min(...timestamps),
        updatedAt: Math.max(...timestamps),
        recovered: true,
      });
    }
  }
  return projects.sort((left, right) => right.updatedAt - left.updatedAt);
}

function normalizeMedia(media) {
  if (!media || typeof media !== "object") return undefined;
  const filename = typeof media.filename === "string" ? path.basename(media.filename.trim()) : "";
  const subfolder = typeof media.subfolder === "string" && !media.subfolder.includes("..") ? media.subfolder.replaceAll("\\", "/") : "";
  if (!filename || !subfolder || media.type !== "output") return undefined;
  return {
    filename,
    subfolder,
    type: "output",
    ...(typeof media.outputDirectory === "string" && path.isAbsolute(media.outputDirectory) ? { outputDirectory: path.resolve(media.outputDirectory) } : {}),
    ...(Number.isFinite(Number(media.size)) ? { size: Number(media.size) } : {}),
    ...(Number.isFinite(Number(media.mtimeMs)) ? { mtimeMs: Number(media.mtimeMs) } : {}),
  };
}

function shortText(value, fallback = "", maximum = 20_000) {
  return typeof value === "string" ? value.slice(0, maximum) : fallback;
}

function normalizeLongVideoVersion(value, fallback, chainId, segmentIndex) {
  if (!value || typeof value !== "object") return null;
  const number = Math.max(1, Math.min(99, Number(value.number) || Number(fallback?.number) || 1));
  const id = shortText(value.id, `${fallback?.id || `segment-${segmentIndex}`}-v${number}`, 100);
  const status = ["waiting", "queued", "success", "error"].includes(value.status) ? value.status : (fallback?.status || "waiting");
  let latentChainId;
  try { latentChainId = normalizeChainId(value.latentChainId || fallback?.latentChainId || chainId); } catch { latentChainId = chainId; }
  return {
    id,
    number,
    prompt: shortText(value.prompt, fallback?.prompt || ""),
    mode: value.mode === "double" ? "double" : "single",
    status,
    ...(shortText(value.promptId) ? { promptId: shortText(value.promptId, "", 100) } : {}),
    ...(Number.isFinite(Number(value.frames)) ? { frames: Number(value.frames) } : {}),
    ...(Number.isFinite(Number(value.actualSeconds)) ? { actualSeconds: Number(value.actualSeconds) } : {}),
    ...(normalizeMedia(value.media) ? { media: normalizeMedia(value.media) } : {}),
    ...(shortText(value.error) ? { error: shortText(value.error, "", 2_000) } : {}),
    latentChainId,
    latentClipIndex: Math.max(1, Math.min(8, Number(value.latentClipIndex) || segmentIndex)),
    createdAt: Number(value.createdAt) || Number(fallback?.createdAt) || Date.now(),
  };
}

function normalizeLongVideoProject(value) {
  if (!value || typeof value !== "object") return null;
  let chainId;
  try { chainId = normalizeChainId(value.chainId || value.id); } catch { return null; }
  const rawSegments = Array.isArray(value.segments) ? value.segments.slice(0, 8) : [];
  const segments = rawSegments.map((segment, arrayIndex) => {
    const index = Number.isInteger(Number(segment?.index)) ? Number(segment.index) : arrayIndex + 1;
    if (index < 1 || index > 8) return null;
    const status = ["waiting", "queued", "success", "error"].includes(segment?.status) ? segment.status : "waiting";
    const base = {
      index,
      id: shortText(segment?.id, `segment-${index}`, 100),
      prompt: shortText(segment?.prompt),
      seconds: Math.max(0, Math.min(15, Number(segment?.seconds) || 0)),
      status,
      ...(shortText(segment?.promptId) ? { promptId: shortText(segment.promptId, "", 100) } : {}),
      ...(Number.isFinite(Number(segment?.frames)) ? { frames: Number(segment.frames) } : {}),
      ...(Number.isFinite(Number(segment?.actualSeconds)) ? { actualSeconds: Number(segment.actualSeconds) } : {}),
      ...(shortText(segment?.lastFrameStored) ? { lastFrameStored: shortText(segment.lastFrameStored, "", 500) } : {}),
      ...(normalizeMedia(segment?.media) ? { media: normalizeMedia(segment.media) } : {}),
      ...(shortText(segment?.error) ? { error: shortText(segment.error, "", 2_000) } : {}),
    };
    const rawVersions = Array.isArray(segment?.versions) ? segment.versions.slice(0, 32) : [];
    const versions = rawVersions.map((version, versionIndex) => normalizeLongVideoVersion(version, { ...base, number: versionIndex + 1, id: base.id, latentChainId: chainId }, chainId, index)).filter(Boolean);
    if (!versions.length && (base.media || base.promptId || base.status === "success")) {
      versions.push(normalizeLongVideoVersion({ ...base, id: `${base.id}-v1`, number: 1, mode: "single", latentChainId: chainId, latentClipIndex: index, createdAt: Number(value.createdAt) || Date.now() }, base, chainId, index));
    }
    const requestedSelection = shortText(segment?.selectedVersionId, "", 100);
    const selectedVersion = versions.find((version) => version.id === requestedSelection) || versions.find((version) => version.status === "success") || versions[0];
    return {
      ...base,
      versions,
      ...(selectedVersion ? { selectedVersionId: selectedVersion.id } : {}),
      draftPrompt: shortText(segment?.draftPrompt, selectedVersion?.prompt || base.prompt),
      draftMode: segment?.draftMode === "double" ? "double" : "single",
    };
  }).filter(Boolean).sort((left, right) => left.index - right.index);
  const segmentCount = Math.max(segments.length, Math.min(8, Number(value.segmentCount) || segments.length));
  const createdAt = Number(value.createdAt) || Date.now();
  const updatedAt = Number(value.updatedAt) || createdAt;
  const status = ["draft", "running", "failed", "assembling", "success", "partial"].includes(value.status) ? value.status : "partial";
  const config = value.config && typeof value.config === "object" ? {
    resolution: ["480p", "720p", "1080p", "custom"].includes(value.config.resolution) ? value.config.resolution : "480p",
    ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"].includes(value.config.ratio) ? value.config.ratio : "16:9",
    customWidth: Number(value.config.customWidth) || 832,
    customHeight: Number(value.config.customHeight) || 480,
    steps: Number(value.config.steps) || 20,
    seed: Number(value.config.seed) || 0,
    accelerationModel: shortText(value.config.accelerationModel, "none", 50),
    sage: Boolean(value.config.sage),
    spectrum: Boolean(value.config.spectrum),
  } : undefined;
  return {
    id: chainId,
    chainId,
    title: shortText(value.title, "无缝长视频", 100) || "无缝长视频",
    status,
    segmentCount,
    segments,
    ...(shortText(value.firstFrameStored) ? { firstFrameStored: shortText(value.firstFrameStored, "", 500) } : {}),
    references: Array.isArray(value.references) ? value.references.slice(0, 32).flatMap((item) => {
      const stored = shortText(item?.stored, "", 500);
      return stored ? [{ name: shortText(item?.name, "参考图", 260), stored }] : [];
    }) : [],
    ...(shortText(value.assemblyPromptId) ? { assemblyPromptId: shortText(value.assemblyPromptId, "", 100) } : {}),
    ...(shortText(value.assemblyChainId) ? { assemblyChainId: shortText(value.assemblyChainId, "", 64) } : {}),
    ...(normalizeMedia(value.finalMedia) ? { finalMedia: normalizeMedia(value.finalMedia) } : {}),
    selectionDirty: Boolean(value.selectionDirty),
    ...(value.versionJob && typeof value.versionJob === "object" && Number.isInteger(Number(value.versionJob.segmentIndex)) && shortText(value.versionJob.versionId) && shortText(value.versionJob.promptId) && shortText(value.versionJob.chainId)
      ? { versionJob: {
          segmentIndex: Math.max(0, Math.min(7, Number(value.versionJob.segmentIndex))),
          versionId: shortText(value.versionJob.versionId, "", 100),
          promptId: shortText(value.versionJob.promptId, "", 100),
          chainId: shortText(value.versionJob.chainId, "", 64),
        } }
      : {}),
    ...(shortText(value.error) ? { error: shortText(value.error, "", 2_000) } : {}),
    ...(config ? { config } : {}),
    createdAt,
    updatedAt,
    recovered: Boolean(value.recovered),
  };
}

function mergeLongVideoProjects(persisted, scanned) {
  const merged = new Map();
  for (const raw of Array.isArray(persisted) ? persisted : []) {
    const project = normalizeLongVideoProject(raw);
    if (project) merged.set(project.chainId, project);
  }
  for (const raw of Array.isArray(scanned) ? scanned : []) {
    const disk = normalizeLongVideoProject(raw);
    if (!disk) continue;
    const current = merged.get(disk.chainId);
    if (!current) {
      merged.set(disk.chainId, disk);
      continue;
    }
    const byIndex = new Map(current.segments.map((segment) => [segment.index, segment]));
    for (const diskSegment of disk.segments) {
      const previous = byIndex.get(diskSegment.index);
      byIndex.set(diskSegment.index, {
        ...previous,
        ...diskSegment,
        id: previous?.id || diskSegment.id,
        prompt: previous?.prompt || diskSegment.prompt,
        seconds: previous?.seconds || diskSegment.seconds,
        promptId: previous?.promptId || diskSegment.promptId,
        frames: previous?.frames || diskSegment.frames,
        actualSeconds: previous?.actualSeconds || diskSegment.actualSeconds,
        lastFrameStored: previous?.lastFrameStored || diskSegment.lastFrameStored,
        media: diskSegment.media,
        error: previous?.error || diskSegment.error,
        versions: previous?.versions?.length ? previous.versions : diskSegment.versions,
        selectedVersionId: previous?.selectedVersionId || diskSegment.selectedVersionId,
        draftPrompt: previous?.draftPrompt || diskSegment.draftPrompt,
        draftMode: previous?.draftMode || diskSegment.draftMode,
      });
    }
    const finalMedia = disk.finalMedia || current.finalMedia;
    merged.set(disk.chainId, {
      ...current,
      status: finalMedia ? "success" : current.status,
      segmentCount: Math.max(current.segmentCount || 0, disk.segmentCount || 0),
      segments: [...byIndex.values()].sort((left, right) => left.index - right.index),
      ...(finalMedia ? { finalMedia } : {}),
      createdAt: Math.min(current.createdAt || disk.createdAt, disk.createdAt),
      updatedAt: Math.max(current.updatedAt || 0, disk.updatedAt || 0),
      recovered: current.recovered && disk.recovered,
    });
  }
  return [...merged.values()].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, LONG_VIDEO_PROJECT_LIMIT);
}

function findLongVideoLatent(roots, chainIdValue, clipIndexValue) {
  const chainId = normalizeChainId(chainIdValue);
  const clipIndex = Number(clipIndexValue);
  if (!Number.isInteger(clipIndex) || clipIndex < 1 || clipIndex > 8) throw new Error("长视频片段编号无效");
  const filename = `clip_${String(clipIndex).padStart(5, "0")}.safetensors`;
  for (const root of uniqueRoots(roots)) {
    const candidate = path.join(root, "h3_continuous", "prism-long", chainId, filename);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile() && fs.statSync(candidate).size > 0) return candidate;
  }
  throw new Error(`未找到 S${String(clipIndex).padStart(2, "0")} 的潜空间版本`);
}

function materializeLongVideoLatentChain({ roots, outputRoot, targetChainId: targetValue, clips, kind = "version", parentChainId = "", secondPass = false }) {
  const targetChainId = normalizeChainId(targetValue);
  const resolvedOutputRoot = path.resolve(outputRoot);
  const latentFolder = path.join(resolvedOutputRoot, "h3_continuous", "prism-long", targetChainId);
  const videoFolder = path.join(resolvedOutputRoot, "video", "long", targetChainId);
  const latentRelative = path.relative(resolvedOutputRoot, latentFolder);
  const videoRelative = path.relative(resolvedOutputRoot, videoFolder);
  if (latentRelative.startsWith("..") || path.isAbsolute(latentRelative) || videoRelative.startsWith("..") || path.isAbsolute(videoRelative)) {
    throw new Error("版本任务目录越界");
  }
  if (fs.existsSync(latentFolder) || fs.existsSync(videoFolder)) throw new Error("这个版本任务已经存在，请重新生成一个版本");
  fs.mkdirSync(latentFolder, { recursive: true });
  fs.mkdirSync(videoFolder, { recursive: true });
  const copied = [];
  try {
    for (const [targetIndex, locator] of (Array.isArray(clips) ? clips : []).entries()) {
      const source = findLongVideoLatent(roots, locator?.chainId, locator?.clipIndex);
      const target = path.join(latentFolder, `clip_${String(targetIndex + 1).padStart(5, "0")}.safetensors`);
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      const sourceSize = fs.statSync(source).size;
      const targetSize = fs.statSync(target).size;
      if (sourceSize !== targetSize) throw new Error("潜空间版本复制不完整");
      copied.push({ source, target, size: targetSize });
      const firstPassSource = path.join(path.dirname(source), "first-pass", path.basename(source));
      if (secondPass && (!fs.existsSync(firstPassSource) || fs.statSync(firstPassSource).size === 0)) throw new Error("二采版本缺少一采续接潜空间，请保留完整项目文件");
      if (fs.existsSync(firstPassSource)) {
        const firstPassTarget = path.join(latentFolder, "first-pass", path.basename(target));
        fs.mkdirSync(path.dirname(firstPassTarget), { recursive: true });
        fs.copyFileSync(firstPassSource, firstPassTarget, fs.constants.COPYFILE_EXCL);
        if (fs.statSync(firstPassSource).size !== fs.statSync(firstPassTarget).size) throw new Error("一采续接潜空间复制不完整");
        copied.push({ source: firstPassSource, target: firstPassTarget, size: fs.statSync(firstPassTarget).size });
      }
    }
    fs.writeFileSync(path.join(videoFolder, ".prism-long-video-child.json"), `${JSON.stringify({ kind, parentChainId: shortText(parentChainId, "", 64), createdAt: Date.now() }, null, 2)}\n`, "utf8");
    return { chainId: targetChainId, latentFolder, videoFolder, copied };
  } catch (error) {
    fs.rmSync(latentFolder, { recursive: true, force: true });
    fs.rmSync(videoFolder, { recursive: true, force: true });
    throw error;
  }
}

module.exports = {
  findLongVideoOutput,
  findLongVideoLatent,
  materializeLongVideoLatentChain,
  mergeLongVideoProjects,
  normalizeChainId,
  normalizeLongVideoProject,
  scanLongVideoProjects,
};

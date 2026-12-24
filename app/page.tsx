"use client";

import { type ClipboardEvent, type CSSProperties, type DragEvent, type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ASPECT_RATIOS,
  AccelerationModel,
  AspectRatioKey,
  FrameFit,
  GenerationMode,
  getFrameSize,
  nearestFrameCount,
  RESOLUTIONS,
  ResolutionKey,
  validateCustomFrameSize,
} from "@/lib/h3-workflow";
import { compileReferenceMentions, findReferenceMention, remapPictureReferences, remapReferenceMentions, type ReferenceMentionKind } from "@/lib/reference-mentions";
import { generationNeedsRiskConfirmation } from "@/lib/h3-risk";
import { reconcileQueueHistory } from "@/lib/h3-queue-history";
import { previewQueueOrder } from "@/lib/h3-queue-order";
import { historyDurationSeconds, normalizeHistoryRecords, paginateHistoryItems } from "@/lib/h3-history";
import LongVideoWorkbench, { type LongVideoMedia, type LongVideoProject, type LongVideoRestoreRequest } from "./long-video-workbench";
import FaceRefineWorkbench, { type FaceSource } from "./face-refine-workbench";

type Status = {
  ok: boolean;
  online: boolean;
  comfyUrl?: string;
  comfyWebsocketUrl?: string;
  comfyProgressUrl?: string;
  running: number;
  pending: number;
  runningPromptId?: string;
  pendingPromptIds?: string[];
  runningJobs?: QueueJob[];
  pendingJobs?: QueueJob[];
  device: string;
  vramTotal: number;
  vramFree: number;
  comfyVersion: string;
  refModelAvailable: boolean;
  runtimeProfile?: string;
  capabilities?: {
    coreAvailable: boolean;
    baseReady: boolean;
    referenceReady: boolean;
    ggufAvailable: boolean;
      ggufMode: boolean;
      sageAvailable: boolean;
      spectrumAvailable: boolean;
    turboReady: boolean;
    secondPassAvailable: boolean;
    autoFaceRefineAvailable: boolean;
    autoFaceRefineUnavailableReason: string;
    secondPassUnavailableReason: string;
    lightx2v544Ready: boolean;
    lightx2v768Ready: boolean;
    rtxSuperResolutionAvailable: boolean;
    rtxSuperResolutionUnavailableReason: string;
    videoSuperResolutionAvailable: boolean;
    videoSuperResolutionBackend: "rtx" | "model" | "";
    motionContextAvailable: boolean;
    digitalHumanMusicAvailable: boolean;
    missing: string[];
    selected: {
      baseModel: string;
      baseModelLoader: "native" | "gguf" | "";
      referenceModel: string;
      referenceModelLoader: "native" | "gguf" | "";
      textEncoder: string;
      textEncoderLoader: "native" | "gguf" | "";
      videoVae: string;
      audioVae: string;
      turboLora: string;
      lightx2v544Lora: string;
      lightx2v768Lora: string;
      upscaleModel: string;
      upscaleModel2x: string;
      upscaleModel4x: string;
    };
  };
  error?: string;
};

type QueueJob = {
  promptId: string;
  kind: "generate" | "upscale" | "face-refine" | "long-video" | "other";
  operation: string;
  title: string;
  source: string;
  scale: number;
  quality: string;
};

type DesktopInfo = Awaited<ReturnType<NonNullable<Window["h3Desktop"]>["getInfo"]>>;
type DetectedBackend = Awaited<ReturnType<NonNullable<Window["h3Desktop"]>["detectComfyUi"]>>[number];
type CustomLora = Awaited<ReturnType<NonNullable<Window["h3Desktop"]>["listCustomLoras"]>>[number];

type QualityPreset = "preview" | "standard" | "balanced" | "fast" | "custom";
type ImageIngestTarget = "first" | "last" | "reference" | "prompt";

type ImageAsset = {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  draftStored?: string;
};

type ReferenceVideoAsset = {
  id: string;
  kind: "video";
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  duration: number;
  normalizedFrames: number;
  useAudio: boolean;
  draftStored?: string;
};

type ReferenceAudioAsset = {
  id: string;
  kind: "audio";
  file: File;
  previewUrl: string;
  duration: number;
  draftStored?: string;
};

type PictureMention = {
  start: number;
  end: number;
  query: string;
};

type HistoryReference = {
  filename: string;
  subfolder: string;
  type: "input" | "asset";
  label: string;
  kind?: "image" | "video" | "audio";
  originalName?: string;
  width?: number;
  height?: number;
  duration?: number;
  normalizedFrames?: number;
  useAudio?: boolean;
};

type HistoryItem = {
  promptId: string;
  status: string;
  completed: boolean;
  startedAt: number;
  completedAt: number;
  error: string;
  mode: GenerationMode;
  prompt: string;
  references: HistoryReference[];
  resolution: ResolutionKey;
  customWidth?: number;
  customHeight?: number;
  aspectRatio?: AspectRatioKey;
  frameFit?: FrameFit;
  steps: number;
  seed: number;
  sage: boolean;
  teSpeed?: boolean;
  spectrum: boolean;
  turbo: boolean;
  accelerationModel?: AccelerationModel;
  customLora?: Partial<CustomLora> & { loraName: string; displayName: string; strength: number };
  customLoras?: Array<Partial<CustomLora> & { loraName: string; displayName: string; strength: number }>;
  turboLowVram: boolean;
  secondPass?: boolean;
  autoFaceRefine?: boolean;
  cropDelivery: boolean;
  rtxUpscale: boolean;
  rtxUpscaleScale: number;
  rtxUpscaleQuality: string;
  width: number;
  height: number;
  frames: number;
  seconds: number;
  prefix: string;
  outputVariants?: Array<{
    role: "first-pass" | "second-pass" | "final";
    label: string;
    filename: string;
    subfolder: string;
    type: string;
  }>;
  filename: string;
  subfolder: string;
  type: string;
  recovered?: boolean;
  outputDirectory?: string;
  motionContext?: boolean;
  chainId?: string;
  segmentIndex?: number;
  segmentCount?: number;
  historyCategory?: "short" | "long";
};

type UpscaleHistoryItem = {
  promptId: string;
  status: "success" | "running" | "error";
  startedAt: number;
  completedAt: number;
  error: string;
  source: string;
  scale: number;
  quality: string;
  filename: string;
  subfolder: string;
  type: string;
  outputDirectory?: string;
};

type GenerationProgress = {
  promptId: string;
  state: "queued" | "running" | "error";
  phase: string;
  percent: number;
  step: number;
  totalSteps: number;
  startedAt: number;
  nodeId: string;
  error: string;
};

type UpscaleProgress = {
  promptId: string;
  state: "queued" | "running" | "error";
  phase: string;
  percent: number;
  startedAt: number;
  nodeId: string;
  source: string;
  scale: number;
  quality: string;
  queuePosition: number;
  error: string;
};

const MODES: Array<{ id: GenerationMode; label: string; hint: string }> = [
  { id: "text", label: "文生视频", hint: "仅提示词" },
  { id: "first", label: "首帧模式", hint: "一张起始图" },
  { id: "first-last", label: "首尾帧", hint: "锁定两端" },
  { id: "reference", label: "全能参考", hint: "图片 / 视频 / 音频" },
];

const MODE_NAMES: Record<GenerationMode, string> = {
  text: "文生视频",
  first: "首帧模式",
  "first-last": "首尾帧模式",
  reference: "全能参考模式",
};

const IMAGE_ACCEPT = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
const VIDEO_ACCEPT = ".mp4,.mov,.webm,.mkv,video/mp4,video/quicktime,video/webm,video/x-matroska";
const AUDIO_ACCEPT = ".wav,.mp3,.m4a,.flac,.ogg,audio/wav,audio/mpeg,audio/mp4,audio/flac,audio/ogg";
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["wav", "mp3", "m4a", "flac", "ogg"]);
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const DRAFT_STORAGE_KEY = "h3-local-console-generation-draft-v1";
const HISTORY_STORAGE_KEY = "h3-local-console-history-v1";
const HISTORY_CATEGORY_STORAGE_KEY = "prism-h3-history-category-v1";
const HISTORY_MAX_ITEMS = 500;
const HISTORY_PAGE_SIZE = 20;
const COMPLETION_SOUND_ENABLED_KEY = "prism-h3-completion-sound-enabled";
const COMPLETION_SOUND_STYLE_KEY = "prism-h3-completion-sound-style";

type CompletionSoundStyle = "prism" | "spark" | "glow";
type HistoryCategory = "all" | "short" | "long";

const COMPLETION_SOUND_OPTIONS: Array<{ id: CompletionSoundStyle; name: string; description: string }> = [
  { id: "prism", name: "棱镜升辉", description: "三音清亮上扬，完成感最明确" },
  { id: "spark", name: "星点", description: "两颗短促晶亮音，轻巧克制" },
  { id: "glow", name: "柔光", description: "柔和低刺激和弦，适合夜间" },
];

function playCompletionSound(style: CompletionSoundStyle) {
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return;
  const context = new AudioContextClass();
  const master = context.createGain();
  master.gain.setValueAtTime(0.0001, context.currentTime);
  master.gain.exponentialRampToValueAtTime(0.16, context.currentTime + 0.015);
  master.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 1.15);
  master.connect(context.destination);
  const notes = style === "spark"
    ? [{ frequency: 880, offset: 0, duration: 0.22 }, { frequency: 1318.5, offset: 0.16, duration: 0.34 }]
    : style === "glow"
      ? [{ frequency: 523.25, offset: 0, duration: 0.8 }, { frequency: 659.25, offset: 0.03, duration: 0.78 }, { frequency: 783.99, offset: 0.06, duration: 0.74 }]
      : [{ frequency: 659.25, offset: 0, duration: 0.28 }, { frequency: 880, offset: 0.16, duration: 0.34 }, { frequency: 1174.66, offset: 0.34, duration: 0.52 }];
  notes.forEach(({ frequency, offset, duration }, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = style === "glow" ? "sine" : index % 2 ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(frequency, context.currentTime + offset);
    gain.gain.setValueAtTime(0.0001, context.currentTime + offset);
    gain.gain.exponentialRampToValueAtTime(style === "glow" ? 0.22 : 0.38, context.currentTime + offset + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + offset + duration);
    oscillator.connect(gain).connect(master);
    oscillator.start(context.currentTime + offset);
    oscillator.stop(context.currentTime + offset + duration + 0.02);
  });
  window.setTimeout(() => void context.close(), 1500);
}
const COMFY_CLIENT_ID = "h3-local-console";

const QUALITY_PRESETS: Array<{
  id: Exclude<QualityPreset, "custom">;
  label: string;
  detail: string;
}> = [
  { id: "preview", label: "快速预览", detail: "480P · 4秒 · 最快可用组合" },
  { id: "standard", label: "标准", detail: "20步 · Spectrum" },
  { id: "balanced", label: "均衡", detail: "10步 · Spectrum" },
  { id: "fast", label: "极速", detail: "6步 · Turbo v4" },
];

function supportedImage(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  return IMAGE_EXTENSIONS.has(extension);
}

function supportedExtension(file: File, allowed: Set<string>) {
  return allowed.has(file.name.split(".").pop()?.toLowerCase() || "");
}

function normalizeIncomingImage(file: File, index: number) {
  if (supportedImage(file)) return file;
  const extension = file.type === "image/png"
    ? "png"
    : file.type === "image/jpeg"
      ? "jpg"
      : file.type === "image/webp"
        ? "webp"
        : "";
  if (!extension) return file;
  return new File([file], `clipboard-image-${Date.now()}-${index + 1}.${extension}`, {
    type: file.type,
    lastModified: file.lastModified || Date.now(),
  });
}

function transferImageFiles(data: DataTransfer) {
  return Array.from(data.files)
    .filter((file) => file.type.startsWith("image/") || supportedImage(file))
    .map(normalizeIncomingImage);
}

function transferMayContainImage(data: DataTransfer) {
  return Array.from(data.items).some((item) => item.kind === "file" && item.type.startsWith("image/")) ||
    Array.from(data.types).includes("Files");
}

function hasSupportedImageHeader(header: Uint8Array) {
  const isPng = header.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => header[index] === value);
  const isJpeg = header.length >= 3 && header[0] === 255 && header[1] === 216 && header[2] === 255;
  const isWebp = header.length >= 12 &&
    String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...header.slice(8, 12)) === "WEBP";
  return isPng || isJpeg || isWebp;
}

async function inspectImage(file: File): Promise<ImageAsset> {
  if (!supportedImage(file)) {
    throw new Error("仅支持 PNG、JPG/JPEG、WEBP 图片；ICO 不能作为视频素材");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("单张图片不能超过50MB");
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!hasSupportedImageHeader(header)) {
    throw new Error("文件内容不是有效的 PNG、JPG/JPEG 或 WEBP 图片");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("图片无法解码，文件可能已经损坏");
  }
  const asset = {
    id: crypto.randomUUID(),
    file,
    previewUrl: URL.createObjectURL(file),
    width: bitmap.width,
    height: bitmap.height,
  };
  bitmap.close();
  return asset;
}

function loadMediaMetadata(element: HTMLMediaElement, url: string) {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("读取媒体信息超时")), 10000);
    element.preload = "metadata";
    element.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    element.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error("媒体无法解码，文件可能已损坏或编码不受支持"));
    };
    element.src = url;
  });
}

async function inspectReferenceVideo(file: File): Promise<ReferenceVideoAsset> {
  if (!supportedExtension(file, VIDEO_EXTENSIONS)) throw new Error("仅支持 MP4、MOV、WEBM、MKV 视频");
  if (file.size > MAX_VIDEO_BYTES) throw new Error("单个参考视频不能超过250MB");
  // Do not require ftyp/EBML at a fixed byte offset. Valid media can carry
  // leading boxes or metadata, while the standalone upscale workbench accepts
  // the same local file. Browser metadata is the compatibility check needed
  // here to obtain duration and dimensions for the Ref2VA workflow.
  const previewUrl = URL.createObjectURL(file);
  const element = document.createElement("video");
  try {
    await loadMediaMetadata(element, previewUrl);
    if (!Number.isFinite(element.duration) || element.duration < 2 || element.duration > 15.05) {
      throw new Error("参考视频时长必须在2～15秒之间");
    }
    return {
      id: crypto.randomUUID(),
      kind: "video",
      file,
      previewUrl,
      width: element.videoWidth,
      height: element.videoHeight,
      duration: element.duration,
      normalizedFrames: Math.max(48, Math.min(360, Math.round(element.duration * 24))),
      useAudio: true,
    };
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    throw error;
  } finally {
    element.removeAttribute("src");
    element.load();
  }
}

async function inspectReferenceAudio(file: File): Promise<ReferenceAudioAsset> {
  if (!supportedExtension(file, AUDIO_EXTENSIONS)) throw new Error("仅支持 WAV、MP3、M4A、FLAC、OGG 音频");
  if (file.size > MAX_AUDIO_BYTES) throw new Error("单个参考音频不能超过100MB");
  const previewUrl = URL.createObjectURL(file);
  const element = document.createElement("audio");
  try {
    await loadMediaMetadata(element, previewUrl);
    if (!Number.isFinite(element.duration) || element.duration < 0.2 || element.duration > 15.05) {
      throw new Error("独立参考音频时长必须在0.2～15秒之间");
    }
    return { id: crypto.randomUUID(), kind: "audio", file, previewUrl, duration: element.duration };
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    throw error;
  } finally {
    element.removeAttribute("src");
    element.load();
  }
}

function formatFileSize(bytes: number) {
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

function ratioLabel(width: number, height: number) {
  const ratio = width / height;
  const common = [
    { value: 16 / 9, label: "16:9" },
    { value: 9 / 16, label: "9:16" },
    { value: 4 / 3, label: "4:3" },
    { value: 3 / 4, label: "3:4" },
    { value: 3 / 2, label: "3:2" },
    { value: 2 / 3, label: "2:3" },
    { value: 1, label: "1:1" },
  ].find((item) => Math.abs(item.value - ratio) < 0.015);
  return common?.label || `${ratio.toFixed(2)}:1`;
}

function scaledDimension(value: number, scale: number) {
  return Math.max(8, Math.round((value * scale) / 8) * 8);
}

function mediaUrl(item: Pick<HistoryItem, "filename" | "subfolder" | "type" | "outputDirectory"> | HistoryReference | Pick<UpscaleHistoryItem, "filename" | "subfolder" | "type" | "outputDirectory">) {
  const query = new URLSearchParams({
    filename: item.filename,
    subfolder: item.subfolder,
    type: item.type,
  });
  if ("outputDirectory" in item && item.outputDirectory) query.set("root", item.outputDirectory);
  return `/api/media?${query.toString()}`;
}

function storedInputMediaUrl(stored: string) {
  const normalized = stored.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized.includes("..")) return "";
  const separator = normalized.lastIndexOf("/");
  return mediaUrl({
    filename: separator >= 0 ? normalized.slice(separator + 1) : normalized,
    subfolder: separator >= 0 ? normalized.slice(0, separator) : "",
    type: "input",
    label: "超分原片",
    kind: "video",
  });
}

function referenceFromStored(stored: string, label: string, kind: "image" | "video" | "audio" = "image"): HistoryReference | null {
  const normalized = stored.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized.includes("..")) return null;
  const separator = normalized.lastIndexOf("/");
  return {
    filename: separator >= 0 ? normalized.slice(separator + 1) : normalized,
    subfolder: separator >= 0 ? normalized.slice(0, separator) : "",
    type: "input",
    label,
    kind,
  };
}

type UploadResult = {
  stored: string;
  asset?: {
    filename: string;
    subfolder: string;
    type: "asset";
    kind: "image" | "video" | "audio";
    originalName: string;
    size: number;
  } | null;
};

function referenceFromUpload(
  result: UploadResult,
  label: string,
  kind: "image" | "video" | "audio",
  metadata: Partial<HistoryReference> = {},
) {
  const fallback = referenceFromStored(result.stored, label, kind);
  if (!result.asset) return fallback;
  return {
    ...result.asset,
    label,
    kind,
    ...metadata,
  } satisfies HistoryReference;
}

function readStoredHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || "[]");
    return normalizeHistoryRecords(saved) as unknown as HistoryItem[];
  } catch {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
    return [];
  }
}

function mergeHistoryItems(primary: unknown[], fallback: unknown[]) {
  const merged = new Map<string, HistoryItem>();
  const normalizedFallback = normalizeHistoryRecords(fallback) as unknown as HistoryItem[];
  const normalizedPrimary = normalizeHistoryRecords(primary) as unknown as HistoryItem[];
  normalizedFallback.forEach((item) => merged.set(item.promptId, item));
  normalizedPrimary.forEach((item) => {
    const cached = merged.get(item.promptId);
    const preserveCancelled = cached?.status === "cancelled" && item.status !== "success";
    merged.set(item.promptId, {
      ...cached,
      ...item,
      ...(preserveCancelled ? {
        status: "cancelled",
        completed: true,
        completedAt: cached.completedAt,
        error: "",
      } : {}),
      references: item.references?.length ? item.references : cached?.references || [],
      ...(cached?.references?.some((reference) => reference.type === "asset") ? {
        references: cached.references,
      } : {}),
    });
  });
  return (normalizeHistoryRecords([...merged.values()]) as unknown as HistoryItem[])
    .sort((left, right) => (right.startedAt || 0) - (left.startedAt || 0))
    .slice(0, HISTORY_MAX_ITEMS);
}

function historyDurationLabel(item: Pick<HistoryItem, "seconds" | "frames">, suffix = "s") {
  const seconds = historyDurationSeconds(item.seconds, item.frames);
  return seconds > 0 ? `${seconds.toFixed(2)}${suffix}` : "时长未记录";
}

function storeHistory(items: HistoryItem[]) {
  const normalizedItems = (normalizeHistoryRecords(items) as unknown as HistoryItem[]).slice(0, HISTORY_MAX_ITEMS);
  localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(normalizedItems));
  window.h3Desktop?.saveHistory(normalizedItems).catch(() => undefined);
}

function HistoryPagination({ page, totalPages, label, onChange }: { page: number; totalPages: number; label: string; onChange: (page: number) => void }) {
  if (totalPages <= 1) return null;
  return <nav className="history-pagination" aria-label={`${label}分页`}>
    <button type="button" disabled={page <= 1} onClick={() => onChange(1)}>首页</button>
    <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</button>
    <span>第 {page} / {totalPages} 页</span>
    <button type="button" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>下一页</button>
    <button type="button" disabled={page >= totalPages} onClick={() => onChange(totalPages)}>末页</button>
  </nav>;
}

function formatStorage(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "无法读取";
  return bytes >= 1024 ** 4
    ? `${(bytes / 1024 ** 4).toFixed(1)} TB 可用`
    : `${(bytes / 1024 ** 3).toFixed(1)} GB 可用`;
}

function elapsedLabel(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}分${String(seconds).padStart(2, "0")}秒` : `${seconds}秒`;
}

function websocketUrl(comfyUrl: string) {
  const url = new URL(comfyUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/ws`;
  url.search = new URLSearchParams({ clientId: COMFY_CLIENT_ID }).toString();
  return url.toString();
}

function nodeProgress(nodeId: string, currentPercent: number) {
  if (nodeId.startsWith("face_")) {
    const stages: Record<string, string> = { face_3: "精修：跟踪并裁切人脸", face_4: "精修：自动提取人物参考", face_18: "精修：人脸采样中", face_19: "精修：解码人脸", face_20: "精修：融合回原片", face_21: "精修：合成视频", face_22: "精修：保存结果" };
    return { phase: stages[nodeId] || "精修：准备模型与参考", percent: 99 };
  }
  if (["5", "8", "9", "10"].includes(nodeId)) return { phase: "正在加载模型", percent: 8 };
  if (["18", "19", "20", "21", "22", "23", "24", "25", "26"].includes(nodeId)) return { phase: "正在读取参考图", percent: 11 };
  if (["2", "3", "4", "6", "7", "11", "12", "31"].includes(nodeId)) return { phase: "正在准备采样", percent: 14 };
  if (nodeId === "13") return { phase: "视频采样中", percent: Math.max(15, currentPercent) };
  if (nodeId === "14" || nodeId === "15") return { phase: "正在解码视频", percent: 82 };
  if (nodeId === "30") return { phase: "正在裁切画面", percent: 86 };
  if (nodeId === "32") return { phase: "RTX 视频超分中", percent: 88 };
  if (nodeId === "16") return { phase: "正在合成视频", percent: 97 };
  if (nodeId === "17") return { phase: "正在保存视频", percent: 99 };
  return { phase: "正在处理", percent: Math.max(6, currentPercent) };
}

function upscaleNodeProgress(nodeId: string, currentPercent: number) {
  if (nodeId === "1") return { phase: "正在读取原始视频", percent: 8 };
  if (nodeId === "2") return { phase: "正在拆分画面与音轨", percent: 14 };
  if (nodeId === "3") return { phase: "正在加载超分模型", percent: Math.max(18, currentPercent) };
  if (nodeId === "4") return { phase: "正在逐帧超分", percent: Math.max(20, currentPercent) };
  if (nodeId === "5") return { phase: "正在调整目标尺寸", percent: 92 };
  if (nodeId === "6") return { phase: "正在重新封装音画", percent: 96 };
  if (nodeId === "7") return { phase: "正在保存超分视频", percent: 99 };
  return { phase: "正在处理超分任务", percent: Math.max(6, currentPercent) };
}

function friendlyGenerationError(value: string) {
  const detail = String(value || "生成失败").trim();
  if (/winerror\s*1455|paging file|pagefile|页面文件|hostbuf|hostbuffer|memoryerror|winerror\s*1450/i.test(detail)) {
    return "系统内存或虚拟内存不足。请停止后端并重启电脑，将分页文件设为系统管理或至少 32GB；32GB 内存电脑建议使用稳定模式。";
  }
  if (/cuda.*out of memory|out of memory.*cuda|cuda oom/i.test(detail)) {
    return "显存不足。请降低视频时长、分辨率或采样步数，关闭 RTX 超分后重试。";
  }
  if (/utf-8.*decode|codec can't decode/i.test(detail)) {
    return "输入文件或路径包含后端无法按 UTF-8 读取的内容。请改用纯英文路径和文件名后重新选择素材。";
  }
  return detail;
}

function friendlyUpscaleError(value: string) {
  const detail = String(value || "超分任务提交失败").trim();
  if (/maximum request body size\s+\d+\s+exceeded/i.test(detail)) {
    return "视频上传被旧版客户端的 100MB 请求上限拦截。请更新客户端后重新提交；新版独立超分支持最大 250MB 视频。";
  }
  return friendlyGenerationError(detail);
}

function formatBytes(value: number) {
  if (!value) return "—";
  return `${(value / 1024 ** 3).toFixed(1)} GB`;
}

function formatDate(timestamp: number) {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function UpscaleComparison({ item }: { item: UpscaleHistoryItem }) {
  const sourceRef = useRef<HTMLVideoElement | null>(null);
  const resultRef = useRef<HTMLVideoElement | null>(null);
  const [split, setSplit] = useState(50);
  const sourceUrl = storedInputMediaUrl(item.source);
  const resultUrl = mediaUrl(item);

  function syncResult(force = false) {
    const source = sourceRef.current;
    const result = resultRef.current;
    if (!source || !result) return;
    if (force || Math.abs(result.currentTime - source.currentTime) > 0.08) result.currentTime = source.currentTime;
  }

  return (
    <div className="upscale-comparison">
      <div className="upscale-comparison-stage" style={{ "--comparison-split": `${split}%` } as CSSProperties}>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={sourceRef}
          controls
          preload="metadata"
          src={sourceUrl}
          onTimeUpdate={() => syncResult()}
          onSeeking={() => syncResult(true)}
          onPlay={() => { syncResult(true); void resultRef.current?.play().catch(() => undefined); }}
          onPause={() => resultRef.current?.pause()}
        />
        <div className="upscale-comparison-result">
          <video ref={resultRef} muted playsInline preload="metadata" src={resultUrl} />
        </div>
        <span className="upscale-comparison-label before">原片</span>
        <span className="upscale-comparison-label after">超分后</span>
        <div className="upscale-comparison-line" aria-hidden="true"><i /></div>
        <input
          aria-label="拖动查看超分前后对比"
          type="range"
          min="0"
          max="100"
          value={split}
          onChange={(event) => setSplit(Number(event.target.value))}
        />
      </div>
      <p>拖动分界线对比同一帧；播放与时间轴以原片控件为准。</p>
    </div>
  );
}

export default function Home() {
  const [view, setView] = useState<"generate" | "long" | "upscale" | "face-refine" | "history">("generate");
  const [faceSource, setFaceSource] = useState<FaceSource | null>(null);
  const [mode, setMode] = useState<GenerationMode>("text");
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>("preview");
  const [resolution, setResolution] = useState<ResolutionKey>("480p");
  const [customWidth, setCustomWidth] = useState("2560");
  const [customHeight, setCustomHeight] = useState("1440");
  const [aspectRatio, setAspectRatio] = useState<AspectRatioKey>("16:9");
  const [frameFit, setFrameFit] = useState<FrameFit>("cover");
  const [steps, setSteps] = useState(4);
  const [seconds, setSeconds] = useState(4);
  const [seed, setSeed] = useState("123456789");
  const [randomSeed, setRandomSeed] = useState(false);
  const [sage, setSage] = useState(true);
  const [spectrum, setSpectrum] = useState(false);
  const [accelerationModel, setAccelerationModel] = useState<AccelerationModel>("turbo4");
  const [customLoras, setCustomLoras] = useState<CustomLora[]>([]);
  const [selectedCustomLoraIds, setSelectedCustomLoraIds] = useState<string[]>([]);
  const [loraManagerOpen, setLoraManagerOpen] = useState(false);
  const [loraImportCategory, setLoraImportCategory] = useState<"style" | "character">("style");
  const [loraImportName, setLoraImportName] = useState("");
  const [loraImportTriggerWords, setLoraImportTriggerWords] = useState("");
  const [loraImportSource, setLoraImportSource] = useState("");
  const [loraImportLicense, setLoraImportLicense] = useState("");
  const [loraBusy, setLoraBusy] = useState("");
  const [turboLowVram, setTurboLowVram] = useState(false);
  const [secondPass, setSecondPass] = useState(false);
  const [autoFaceRefine, setAutoFaceRefine] = useState(false);
  const [rtxUpscale, setRtxUpscale] = useState(false);
  const [rtxUpscaleScale, setRtxUpscaleScale] = useState(2);
  const [rtxUpscaleQuality, setRtxUpscaleQuality] = useState<"LOW" | "MEDIUM" | "HIGH" | "ULTRA">("ULTRA");
  const [cropDelivery, setCropDelivery] = useState(false);
  const [title, setTitle] = useState("我的H3视频");
  const [prompt, setPrompt] = useState("");
  const [firstFrame, setFirstFrame] = useState<ImageAsset | null>(null);
  const [firstLastFirstFrame, setFirstLastFirstFrame] = useState<ImageAsset | null>(null);
  const [lastFrame, setLastFrame] = useState<ImageAsset | null>(null);
  const [referenceFiles, setReferenceFiles] = useState<ImageAsset[]>([]);
  const [referenceVideos, setReferenceVideos] = useState<ReferenceVideoAsset[]>([]);
  const [referenceAudios, setReferenceAudios] = useState<ReferenceAudioAsset[]>([]);
  const [previewAsset, setPreviewAsset] = useState<ImageAsset | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [longVideoProjects, setLongVideoProjects] = useState<LongVideoProject[]>([]);
  const [deletedLongVideoChainIds, setDeletedLongVideoChainIds] = useState<string[]>([]);
  const [historyCategory, setHistoryCategory] = useState<HistoryCategory>(() => {
    if (typeof window === "undefined") return "short";
    const saved = window.localStorage.getItem(HISTORY_CATEGORY_STORAGE_KEY);
    return saved === "all" || saved === "long" ? saved : "short";
  });
  const [shortHistoryPage, setShortHistoryPage] = useState(1);
  const [longHistoryPage, setLongHistoryPage] = useState(1);
  const [longVideoRestore, setLongVideoRestore] = useState<LongVideoRestoreRequest | null>(null);
  const [upscaleHistory, setUpscaleHistory] = useState<UpscaleHistoryItem[]>([]);
  const [upscaleFile, setUpscaleFile] = useState<File | null>(null);
  const [standaloneUpscaleScale, setStandaloneUpscaleScale] = useState(2);
  const [standaloneUpscaleQuality, setStandaloneUpscaleQuality] = useState<"LOW" | "MEDIUM" | "HIGH" | "ULTRA">("ULTRA");
  const [upscaleBusy, setUpscaleBusy] = useState(false);
  const [upscalePreviewUrl, setUpscalePreviewUrl] = useState("");
  const [upscaleProgress, setUpscaleProgress] = useState<UpscaleProgress | null>(null);
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null);
  const [progressClock, setProgressClock] = useState(() => Date.now());
  const [openHistoryInfo, setOpenHistoryInfo] = useState<string | null>(null);
  const [promptDetail, setPromptDetail] = useState<HistoryItem | null>(null);
  const [secondPassDetail, setSecondPassDetail] = useState<HistoryItem | null>(null);
  const [historyReferencePreview, setHistoryReferencePreview] = useState<HistoryReference | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [queueBusy, setQueueBusy] = useState("");
  const [queueDraggedPromptId, setQueueDraggedPromptId] = useState("");
  const [queueDragOverPromptId, setQueueDragOverPromptId] = useState("");
  const [queuePreviewPromptIds, setQueuePreviewPromptIds] = useState<string[]>([]);
  const [queueDragPointer, setQueueDragPointer] = useState<{ x: number; y: number } | null>(null);
  const [queueDropSettlingPromptId, setQueueDropSettlingPromptId] = useState("");
  const [historyBusy, setHistoryBusy] = useState("");
  const [busy, setBusy] = useState(false);
  const [submissionStage, setSubmissionStage] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [acknowledgedRiskKey, setAcknowledgedRiskKey] = useState("");
  const [compareTime, setCompareTime] = useState(0);
  const [desktopInfo, setDesktopInfo] = useState<DesktopInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(() => typeof window !== "undefined" && (new URLSearchParams(window.location.search).get("theme") === "light" || window.localStorage.getItem("prism-h3-theme") === "light") ? "light" : "dark");
  const [completionSoundEnabled, setCompletionSoundEnabled] = useState(() => typeof window === "undefined" || window.localStorage.getItem(COMPLETION_SOUND_ENABLED_KEY) !== "false");
  const [completionSoundStyle, setCompletionSoundStyle] = useState<CompletionSoundStyle>(() => {
    if (typeof window === "undefined") return "prism";
    const saved = window.localStorage.getItem(COMPLETION_SOUND_STYLE_KEY);
    return saved === "spark" || saved === "glow" ? saved : "prism";
  });
  const [backendUrl, setBackendUrl] = useState("http://127.0.0.1:8188");
  const [backendProfiles, setBackendProfiles] = useState<DesktopInfo["backendProfiles"]>([]);
  const [selectedBackendId, setSelectedBackendId] = useState("");
  const [autoStartBackend, setAutoStartBackend] = useState(false);
  const [detectedBackends, setDetectedBackends] = useState<DetectedBackend[]>([]);
  const [backendAction, setBackendAction] = useState<"" | "detect" | "start" | "stop" | "free" | "output" | "scan">("");
  const [settingsError, setSettingsError] = useState("");
  const [dragTarget, setDragTarget] = useState<"first" | "last" | "reference" | "prompt" | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [pictureMention, setPictureMention] = useState<PictureMention | null>(null);
  const [pictureMentionSelection, setPictureMentionSelection] = useState(0);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const queueItemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const queueFlipRectsRef = useRef(new Map<string, DOMRect>());
  const queuePreviewPromptIdsRef = useRef<string[]>([]);
  const queueDropCommittedRef = useRef(false);
  const firstFrameInputRef = useRef<HTMLInputElement | null>(null);
  const lastFrameInputRef = useRef<HTMLInputElement | null>(null);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const referenceVideoInputRef = useRef<HTMLInputElement | null>(null);
  const referenceAudioInputRef = useRef<HTMLInputElement | null>(null);
  const upscaleInputRef = useRef<HTMLInputElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const assetUrlsRef = useRef(new Set<string>());
  const progressNodeRef = useRef("");
  const upscaleNodeRef = useRef("");
  const jobKindsRef = useRef<Record<string, QueueJob["kind"]>>({});
  const lowVramDefaultsAppliedRef = useRef(false);
  const previewSyncKeyRef = useRef("");
  const completionSoundReadyRef = useRef(false);
  const announcedSuccessIdsRef = useRef(new Set<string>());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem(HISTORY_CATEGORY_STORAGE_KEY, historyCategory);
  }, [historyCategory]);

  function applyTheme(next: "dark" | "light") {
    setTheme(next);
    window.localStorage.setItem("prism-h3-theme", next);
    document.documentElement.dataset.theme = next;
  }

  function updateCompletionSoundEnabled(enabled: boolean) {
    setCompletionSoundEnabled(enabled);
    window.localStorage.setItem(COMPLETION_SOUND_ENABLED_KEY, String(enabled));
  }

  function updateCompletionSoundStyle(style: CompletionSoundStyle) {
    setCompletionSoundStyle(style);
    window.localStorage.setItem(COMPLETION_SOUND_STYLE_KEY, style);
    playCompletionSound(style);
  }

  useEffect(() => {
    const successfulIds = new Set([
      ...history.filter((item) => item.status === "success" && item.filename && !item.recovered).map((item) => item.promptId),
      ...upscaleHistory.filter((item) => item.status === "success" && item.filename).map((item) => `upscale:${item.promptId}`),
    ]);
    if (!completionSoundReadyRef.current) {
      announcedSuccessIdsRef.current = successfulIds;
      completionSoundReadyRef.current = true;
      return;
    }
    const hasNewSuccess = [...successfulIds].some((id) => !announcedSuccessIdsRef.current.has(id));
    announcedSuccessIdsRef.current = successfulIds;
    if (hasNewSuccess && completionSoundEnabled) playCompletionSound(completionSoundStyle);
  }, [completionSoundEnabled, completionSoundStyle, history, upscaleHistory]);

  const frames = useMemo(() => nearestFrameCount(seconds), [seconds]);
  const referenceTotal = referenceFiles.length + referenceVideos.length + referenceAudios.length;
  const referenceVideoAudioCount = referenceVideos.filter((asset) => asset.useAudio).length;
  const referenceMentionOptions = useMemo(() => {
    if (!pictureMention) return [];
    const rawQuery = pictureMention.query.trim().toLowerCase();
    const prefix = rawQuery.match(/^(图片|视频|音频)/)?.[1] || "";
    const query = rawQuery.replace(/^(图片|视频|音频)/, "");
    const options: Array<{ kind: ReferenceMentionKind; label: string; index: number; asset: ImageAsset | ReferenceVideoAsset | ReferenceAudioAsset }> = [
      ...referenceFiles.map((asset, index) => ({ kind: "Picture" as const, label: "图片", index, asset })),
      ...referenceVideos.map((asset, index) => ({ kind: "Video" as const, label: "视频", index, asset })),
      ...referenceVideos.filter((asset) => asset.useAudio).map((asset, index) => ({ kind: "Audio" as const, label: "音频", index, asset })),
      ...referenceAudios.map((asset, index) => ({ kind: "Audio" as const, label: "音频", index: referenceVideoAudioCount + index, asset })),
    ];
    return options.filter((option) =>
      (!prefix || option.label === prefix) &&
      (!query || String(option.index + 1).includes(query) || option.asset.file.name.toLowerCase().includes(query)),
    );
  }, [pictureMention, referenceAudios, referenceFiles, referenceVideoAudioCount, referenceVideos]);
  const actualSeconds = frames / 24;
  const customWidthNumber = Number(customWidth);
  const customHeightNumber = Number(customHeight);
  const customSizeError = resolution === "custom" ? validateCustomFrameSize(customWidthNumber, customHeightNumber) : "";
  const size = getFrameSize(
    resolution,
    aspectRatio,
    customSizeError ? 2560 : customWidthNumber,
    customSizeError ? 1440 : customHeightNumber,
  );
  const latest = history.find((item) => item.filename && item.status === "success" && !item.recovered)
    || history.find((item) => item.filename && item.status === "success");
  const progressHistoryItem = generationProgress
    ? history.find((item) => item.promptId === generationProgress.promptId)
    : null;
  const completedProgressOutput = Boolean(
    progressHistoryItem?.filename && progressHistoryItem.status === "success",
  );
  const showGenerationProgress = Boolean(generationProgress && !completedProgressOutput);
  const progressElapsed = generationProgress
    ? elapsedLabel(progressClock - generationProgress.startedAt)
    : "0秒";
  const progressPhase = generationProgress?.state === "running" &&
    !generationProgress.nodeId &&
    progressClock - generationProgress.startedAt >= 8000
    ? "后端正在加载模型，首次运行可能需要较长时间"
    : generationProgress?.phase || "";
  const completedUpscaleOutput = Boolean(
    upscaleProgress && upscaleHistory.some((item) => item.promptId === upscaleProgress.promptId && item.status === "success"),
  );
  const showUpscaleProgress = Boolean(upscaleProgress && !completedUpscaleOutput);
  const upscaleProgressElapsed = upscaleProgress
    ? elapsedLabel(progressClock - upscaleProgress.startedAt)
    : "0秒";
  const upscaleQueueJobs = [
    ...(status?.runningJobs || []).map((job) => ({ ...job, state: "running" as const, position: 0 })),
    ...(status?.pendingJobs || []).map((job, index) => ({ ...job, state: "queued" as const, position: index + 1 })),
  ].filter((job) => job.kind === "upscale");
  const selectedItems = selected
    .map((id) => history.find((item) => item.promptId === id))
    .filter(Boolean) as HistoryItem[];
  const groupedLongVideoProjects = useMemo(() => {
    const deleted = new Set(deletedLongVideoChainIds);
    const projects = new Map<string, LongVideoProject>();
    for (const project of longVideoProjects) {
      const chainId = project.chainId || project.id;
      if (chainId && !deleted.has(chainId)) projects.set(chainId, { ...project, id: chainId, chainId });
    }
    for (const item of history.filter((entry) => entry.historyCategory !== "short" && Boolean(entry.chainId) && !deleted.has(entry.chainId!))) {
      const chainId = item.chainId!;
      const current = projects.get(chainId) || {
        id: chainId,
        chainId,
        title: item.prefix?.split("/").at(-1)?.replace(/^S\d{2}_/, "") || "无缝长视频",
        status: "partial" as const,
        segmentCount: item.segmentCount || item.segmentIndex || 0,
        segments: [],
        references: [],
        createdAt: item.startedAt,
        updatedAt: item.completedAt || item.startedAt,
        recovered: true,
      };
      const index = item.segmentIndex || current.segments.length + 1;
      const media = item.filename ? {
        filename: item.filename,
        subfolder: item.subfolder,
        type: "output" as const,
        outputDirectory: item.outputDirectory,
      } : undefined;
      const previous = current.segments.find((segment) => (segment.index || current.segments.indexOf(segment) + 1) === index);
      const segment = {
        ...previous,
        index,
        id: previous?.id || `history-${chainId}-${index}`,
        prompt: previous?.prompt || item.prompt,
        seconds: item.seconds || previous?.seconds || 6,
        status: media ? "success" as const : item.status === "error" ? "error" as const : previous?.status || "waiting" as const,
        promptId: previous?.promptId || item.promptId,
        frames: item.frames || previous?.frames,
        actualSeconds: item.seconds || previous?.actualSeconds,
        media: previous?.media || media,
        error: previous?.error || item.error,
      };
      const segments = [...current.segments.filter((candidate) => (candidate.index || current.segments.indexOf(candidate) + 1) !== index), segment]
        .sort((left, right) => (left.index || 0) - (right.index || 0));
      projects.set(chainId, {
        ...current,
        segmentCount: Math.max(current.segmentCount || 0, item.segmentCount || 0, index),
        segments,
        createdAt: Math.min(current.createdAt || item.startedAt, item.startedAt),
        updatedAt: Math.max(current.updatedAt || 0, item.completedAt || item.startedAt),
      });
    }
    return [...projects.values()].sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
  }, [deletedLongVideoChainIds, history, longVideoProjects]);
  const regularHistory = history.filter((item) => item.historyCategory === "short" || !item.chainId);
  const shortHistoryPagination = paginateHistoryItems(regularHistory, shortHistoryPage, HISTORY_PAGE_SIZE);
  const longHistoryPagination = paginateHistoryItems(groupedLongVideoProjects, longHistoryPage, HISTORY_PAGE_SIZE);
  const activeShortHistoryPage = shortHistoryPagination.page;
  const activeLongHistoryPage = longHistoryPagination.page;
  const shortHistoryPageCount = shortHistoryPagination.totalPages;
  const longHistoryPageCount = longHistoryPagination.totalPages;
  const visibleRegularHistory = shortHistoryPagination.items;
  const visibleLongVideoProjects = longHistoryPagination.items;
  const actualPendingJobs = status?.pendingJobs || [];
  const actualPendingPromptIds = actualPendingJobs.map((job) => job.promptId);
  const queuePreviewIsCurrent = queuePreviewPromptIds.length === actualPendingPromptIds.length
    && queuePreviewPromptIds.every((promptId) => actualPendingPromptIds.includes(promptId));
  const pendingJobsByPromptId = new Map(actualPendingJobs.map((job) => [job.promptId, job]));
  const displayedPendingJobs = queuePreviewIsCurrent
    ? queuePreviewPromptIds.flatMap((promptId) => {
        const job = pendingJobsByPromptId.get(promptId);
        return job ? [job] : [];
      })
    : actualPendingJobs;
  const queueItems = [
    ...((status?.runningJobs || []).map((job) => ({ promptId: job.promptId, job, state: "running" as const, position: 0 }))),
    ...(displayedPendingJobs.map((job, index) => ({
      promptId: job.promptId,
      job,
      state: "pending" as const,
      position: index + 1,
    }))),
  ].map((entry) => ({
    ...entry,
    item: history.find((item) => item.promptId === entry.promptId),
  }));
  const draggedQueueEntry = queueItems.find((entry) => entry.promptId === queueDraggedPromptId);
  const draggedQueueTargetPosition = displayedPendingJobs.findIndex((job) => job.promptId === queueDraggedPromptId) + 1;

  useLayoutEffect(() => {
    const previousRects = queueFlipRectsRef.current;
    if (previousRects.size === 0) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const [promptId, previousRect] of previousRects) {
      const element = queueItemRefs.current[promptId];
      if (!element) continue;
      const currentRect = element.getBoundingClientRect();
      const deltaY = previousRect.top - currentRect.top;
      if (!reduceMotion && Math.abs(deltaY) > 1) {
        element.animate(
          [
            { transform: `translateY(${deltaY}px)` },
            { transform: "translateY(0)" },
          ],
          { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" },
        );
      }
    }
    previousRects.clear();
  }, [queuePreviewPromptIds]);
  const capabilities = status?.capabilities;
  const desktopBridgeAvailable = typeof window !== "undefined" && Boolean(window.h3Desktop);
  const currentVramGiB = (status?.vramTotal || 0) / 1024 ** 3;
  const is8GbProfile = Boolean(
    capabilities?.ggufMode ||
      status?.runtimeProfile === "8gb_lite" ||
      (currentVramGiB > 0 && currentVramGiB <= 9),
  );

  useEffect(() => {
    if (!draftReady || qualityPreset !== "preview" || !capabilities) return;
    const previewAcceleration: AccelerationModel = capabilities.turboReady
      ? "turbo4"
      : capabilities.lightx2v544Ready && mode !== "reference"
        ? "lightx2v-544p-v1"
        : "none";
    const syncKey = [
      mode,
      previewAcceleration,
      capabilities.sageAvailable,
      capabilities.ggufMode,
      is8GbProfile,
      selectedCustomLoraIds.length,
    ].join(":");
    if (previewSyncKeyRef.current === syncKey) return;
    previewSyncKeyRef.current = syncKey;
    setResolution("480p");
    setSeconds(4);
    setAccelerationModel(previewAcceleration);
    setSteps(previewAcceleration === "turbo4" ? 4 : previewAcceleration === "lightx2v-544p-v1" ? 8 : 5);
    setSage(capabilities.sageAvailable && !capabilities.ggufMode);
    setSpectrum(false);
    setTurboLowVram(previewAcceleration === "turbo4" && is8GbProfile);
    setSelectedCustomLoraIds([]);
    setSecondPass(false);
    setRtxUpscale(false);
    setCropDelivery(false);
  }, [capabilities, draftReady, is8GbProfile, mode, qualityPreset, selectedCustomLoraIds.length]);
  const effectiveSage = Boolean(sage && capabilities?.sageAvailable && !capabilities?.ggufMode);
  const turbo = accelerationModel !== "none";
  const accelerationReady = accelerationModel === "none" ||
    (accelerationModel === "turbo4" && capabilities?.turboReady) ||
    (accelerationModel === "lightx2v-544p-v1" && capabilities?.lightx2v544Ready) ||
    (accelerationModel === "lightx2v-768p-v1" && capabilities?.lightx2v768Ready);
  const effectiveAccelerationModel: AccelerationModel = accelerationReady ? accelerationModel : "none";
  const selectedCustomLoras = selectedCustomLoraIds
    .map((id) => customLoras.find((item) => item.id === id))
    .filter((item): item is CustomLora => Boolean(item));
  const effectiveCustomLoras = selectedCustomLoras.filter((item) => (
    item.enabled && item.status === "ready" &&
    (item.targetBranch === "h3" || (mode === "reference" ? item.targetBranch === "ref2va" : item.targetBranch === "fl2va")) &&
    !capabilities?.ggufMode && !effectiveAccelerationModel.startsWith("lightx2v-")
  ));
  const effectiveTurbo = effectiveAccelerationModel !== "none";
  const classicTurboActive = effectiveAccelerationModel === "turbo4";
  const secondPassEligible = Boolean(capabilities?.secondPassAvailable);
  const effectiveSecondPass = secondPass && secondPassEligible;
  const effectiveSpectrum = Boolean(
    spectrum && capabilities?.spectrumAvailable && !capabilities?.ggufMode && !effectiveTurbo,
  );
  const effectiveRtxUpscale = Boolean(
    rtxUpscale && capabilities?.videoSuperResolutionAvailable,
  );
  const outputScale = effectiveRtxUpscale ? rtxUpscaleScale : 1;
  const baseOutputWidth = cropDelivery ? size.deliveryWidth : size.width;
  const baseOutputHeight = cropDelivery ? size.deliveryHeight : size.height;
  const deliveryCropAvailable = size.deliveryWidth !== size.width || size.deliveryHeight !== size.height;
  const finalOutputWidth = scaledDimension(baseOutputWidth, outputScale);
  const finalOutputHeight = scaledDimension(baseOutputHeight, outputScale);
  const activeFirstFrame = mode === "first-last" ? firstLastFirstFrame : firstFrame;
  const previewRole = previewAsset?.id === firstFrame?.id || previewAsset?.id === firstLastFirstFrame?.id
    ? "first"
    : previewAsset?.id === lastFrame?.id
      ? "last"
      : "reference";
  const activeModeReady = mode === "reference"
    ? capabilities?.referenceReady
    : capabilities?.baseReady;
  const selectedBackendProfile = backendProfiles.find((profile) => profile.id === selectedBackendId) || null;
  const generationPixels = size.width * size.height;
  const riskConfirmationRequired = generationNeedsRiskConfirmation({
    width: size.width,
    height: size.height,
    seconds,
    steps,
    lowVram: is8GbProfile,
  });
  const currentRiskKey = riskConfirmationRequired
    ? `${is8GbProfile ? "8gb" : "standard"}:${size.width}x${size.height}:${seconds}:${steps}`
    : "";
  const riskAcknowledged = Boolean(currentRiskKey && acknowledgedRiskKey === currentRiskKey);

  const refresh = useCallback(async () => {
    if (window.h3Desktop) {
      try {
        const [projects, deletedChainIds] = await Promise.all([
          window.h3Desktop.listLongVideoProjects(),
          window.h3Desktop.listDeletedLongVideoProjects(),
        ]);
        setLongVideoProjects(projects as LongVideoProject[]);
        setDeletedLongVideoChainIds(deletedChainIds);
      } catch {
        // Disk recovery is best-effort; ordinary history refresh still continues.
      }
    }
    try {
      const [statusResponse, historyResponse, upscaleHistoryResponse] = await Promise.all([
        fetch("/api/status", { cache: "no-store" }),
        fetch("/api/history", { cache: "no-store" }),
        fetch("/api/upscale-history", { cache: "no-store" }),
      ]);
      const statusData = await statusResponse.json();
      const historyData = await historyResponse.json();
      const upscaleHistoryData = await upscaleHistoryResponse.json();
      const runningJobs = Array.isArray(statusData.runningJobs) ? statusData.runningJobs as QueueJob[] : [];
      const pendingJobs = Array.isArray(statusData.pendingJobs) ? statusData.pendingJobs as QueueJob[] : [];
      const refreshedUpscaleHistory = upscaleHistoryData.ok ? upscaleHistoryData.items as UpscaleHistoryItem[] : [];
      jobKindsRef.current = Object.fromEntries([
        ...runningJobs,
        ...pendingJobs,
        ...refreshedUpscaleHistory.map((item) => ({ promptId: item.promptId, kind: "upscale" as const })),
      ].map((job) => [job.promptId, job.kind]));
      setStatus(statusData);
      if (upscaleHistoryData.ok) setUpscaleHistory(refreshedUpscaleHistory);
      const detectedVramGiB = (statusData.vramTotal || 0) / 1024 ** 3;
      const detectedLowVram = statusData.capabilities?.ggufMode || statusData.runtimeProfile === "8gb_lite" || (detectedVramGiB > 0 && detectedVramGiB <= 9);
      if (detectedLowVram && !lowVramDefaultsAppliedRef.current) {
        lowVramDefaultsAppliedRef.current = true;
        setResolution("480p");
        setTurboLowVram(true);
      }
      const localHistory = readStoredHistory();
      let persistentHistory: HistoryItem[] = [];
      if (window.h3Desktop) {
        try {
          persistentHistory = (await window.h3Desktop.loadHistory()) as HistoryItem[];
        } catch {
          persistentHistory = [];
        }
      }
      const storedHistory = mergeHistoryItems(persistentHistory, localHistory);
      const backendHistoryItems = historyData.ok
        ? normalizeHistoryRecords(historyData.items) as unknown as HistoryItem[]
        : [];
      const mergedHistory = historyData.ok
        ? mergeHistoryItems(backendHistoryItems, storedHistory)
        : storedHistory;
      const reconciledHistory = reconcileQueueHistory(mergedHistory, {
        runningPromptIds: runningJobs.map((job) => job.promptId),
        pendingPromptIds: pendingJobs.map((job) => job.promptId),
        backendHistoryPromptIds: backendHistoryItems.map((item) => item.promptId),
        backendHistoryAvailable: Boolean(historyData.ok),
      });
      setHistory(reconciledHistory);
      storeHistory(reconciledHistory);
      setUpscaleProgress((current) => {
        const runningJob = runningJobs.find((job) => job.kind === "upscale");
        const pendingJob = pendingJobs.find((job) => job.kind === "upscale");
        const target = runningJob || pendingJob;
        if (target) {
          const queuedBefore = pendingJob ? pendingJobs.findIndex((job) => job.promptId === pendingJob.promptId) : 0;
          const queuePosition = pendingJob ? runningJobs.length + queuedBefore + 1 : 0;
          if (current?.promptId === target.promptId) {
            return {
              ...current,
              state: runningJob ? "running" : "queued",
              phase: runningJob ? (current.state === "queued" ? "正在准备超分" : current.phase) : `排队等待中 · 前方 ${Math.max(0, queuePosition - 1)} 个任务`,
              percent: runningJob ? Math.max(6, current.percent) : 3,
              queuePosition,
            };
          }
          return {
            promptId: target.promptId,
            state: runningJob ? "running" : "queued",
            phase: runningJob ? "正在准备超分" : `排队等待中 · 前方 ${Math.max(0, queuePosition - 1)} 个任务`,
            percent: runningJob ? 6 : 3,
            startedAt: Date.now(),
            nodeId: "",
            source: target.source,
            scale: target.scale,
            quality: target.quality,
            queuePosition,
            error: "",
          };
        }
        if (current) {
          const completed = refreshedUpscaleHistory.find((item) => item.promptId === current.promptId);
          if (completed?.status === "error") return { ...current, state: "error", phase: "超分失败", error: completed.error || "超分失败" };
          if (completed?.status === "success") return null;
        }
        return current;
      });
      setGenerationProgress((current) => {
        const failed = current
          ? reconciledHistory.find((item) => item.promptId === current.promptId && item.status === "error")
          : null;
        if (failed && current) return { ...current, state: "error", phase: "生成失败", error: friendlyGenerationError(failed.error || "生成失败") };
        const runningGeneration = runningJobs.find((job) => job.kind === "generate");
        if (runningGeneration) {
          const runningItem = reconciledHistory.find((item) => item.promptId === runningGeneration.promptId);
          if (current && current.promptId === runningGeneration.promptId) {
            return current.state === "queued"
              ? { ...current, state: "running", phase: "正在启动生成", percent: Math.max(6, current.percent) }
              : current;
          }
          return {
            promptId: runningGeneration.promptId,
            state: "running",
            phase: "正在启动生成",
            percent: 6,
            step: 0,
            totalSteps: runningItem?.steps || 0,
            startedAt: runningItem?.startedAt || Date.now(),
            nodeId: "",
            error: "",
          };
        }
        const pendingPromptId = pendingJobs.find((job) => job.kind === "generate")?.promptId;
        if (pendingPromptId) {
          const pendingItem = reconciledHistory.find((item) => item.promptId === pendingPromptId);
          if (current && current.promptId === pendingPromptId && current.state === "queued") return current;
          return {
            promptId: pendingPromptId,
            state: "queued",
            phase: "队列等待中",
            percent: 3,
            step: 0,
            totalSteps: pendingItem?.steps || 0,
            startedAt: pendingItem?.startedAt || Date.now(),
            nodeId: "",
            error: "",
          };
        }
        const currentItem = current
          ? reconciledHistory.find((item) => item.promptId === current.promptId)
          : null;
        if (currentItem?.completed || currentItem?.status === "cancelled") return null;
        return current;
      });
    } catch {
      const storedHistory = readStoredHistory();
      if (storedHistory.length) setHistory(storedHistory);
      setStatus({
        ok: false,
        online: false,
        running: 0,
        pending: 0,
        device: "",
        vramTotal: 0,
        vramFree: 0,
        comfyVersion: "",
        refModelAvailable: false,
        error: "前端无法读取本地服务",
      });
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 3500);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const refreshWhenFocused = () => void refresh();
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenFocused);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenFocused);
    };
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => setProgressClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!status?.online || (!status.comfyWebsocketUrl && !status.comfyProgressUrl)) return;
    let socket: WebSocket | null = null;
    let progressEvents: EventSource | null = null;

    const handleProgressMessage = (payload: string) => {
      let message: { type?: string; data?: Record<string, unknown> };
      try {
        message = JSON.parse(payload) as { type?: string; data?: Record<string, unknown> };
      } catch {
        return;
      }
      const data = message.data || {};
      const promptId = typeof data.prompt_id === "string" ? data.prompt_id : "";
      const isUpscale = Boolean(promptId && jobKindsRef.current[promptId] === "upscale");
      if (promptId && jobKindsRef.current[promptId] === "face-refine") return;

      if (message.type === "execution_start" && promptId) {
        const executionStartedAt = Date.now();
        setProgressClock(executionStartedAt);
        if (isUpscale) {
          setUpscaleProgress((current) => current?.promptId === promptId
            ? { ...current, state: "running", phase: "正在准备超分", percent: Math.max(6, current.percent), startedAt: current.startedAt || executionStartedAt, queuePosition: 0 }
            : current);
          return;
        }
        setGenerationProgress((current) => ({
          promptId,
          state: "running",
          phase: "正在启动生成",
          percent: Math.max(6, current?.promptId === promptId ? current.percent : 0),
          step: current?.promptId === promptId ? current.step : 0,
          totalSteps: current?.promptId === promptId ? current.totalSteps : 0,
          startedAt: executionStartedAt,
          nodeId: "",
          error: "",
        }));
        setHistory((current) => {
          const next = current.map((item) => item.promptId === promptId
            ? { ...item, status: "running", completed: false, startedAt: executionStartedAt }
            : item);
          storeHistory(next);
          return next;
        });
        return;
      }

      if (message.type === "executing" && promptId) {
        const nodeId = data.node == null ? "" : String(data.node);
        if (isUpscale) {
          upscaleNodeRef.current = nodeId;
          setUpscaleProgress((current) => {
            if (!current || current.promptId !== promptId) return current;
            if (!nodeId) return { ...current, phase: "正在登记超分结果", percent: 99 };
            const mapped = upscaleNodeProgress(nodeId, current.percent);
            return { ...current, state: "running", phase: mapped.phase, percent: mapped.percent, nodeId, queuePosition: 0 };
          });
          return;
        }
        progressNodeRef.current = nodeId;
        setGenerationProgress((current) => {
          if (current && current.promptId !== promptId) return current;
          if (!nodeId) {
            return current
              ? { ...current, phase: "正在登记生成结果", percent: 99 }
              : current;
          }
          const mapped = nodeProgress(nodeId, current?.percent || 0);
          return {
            promptId,
            state: "running",
            phase: mapped.phase,
            percent: mapped.percent,
            step: current?.step || 0,
            totalSteps: current?.totalSteps || 0,
            startedAt: current?.startedAt || Date.now(),
            nodeId,
            error: "",
          };
        });
        return;
      }

      if (message.type === "progress" && promptId) {
        if (isUpscale) {
          const nodeId = String(data.node || upscaleNodeRef.current || "");
          const value = Number(data.value || 0);
          const max = Math.max(1, Number(data.max || 1));
          const ratio = Math.min(1, Math.max(0, value / max));
          setUpscaleProgress((current) => current?.promptId === promptId
            ? {
                ...current,
                state: "running",
                phase: "正在逐帧超分",
                percent: Math.round(20 + ratio * 70),
                nodeId,
                queuePosition: 0,
              }
            : current);
          return;
        }
        const nodeId = String(data.node || progressNodeRef.current || "");
        const value = Number(data.value || 0);
        const max = Math.max(1, Number(data.max || 1));
        const ratio = Math.min(1, Math.max(0, value / max));
        setGenerationProgress((current) => {
          if (!current || current.promptId !== promptId) return current;
          if (nodeId === "face_18") return { ...current, phase: "精修：人脸采样中", step: value, totalSteps: max, percent: 99, nodeId };
          if (nodeId === "13") {
            return {
              ...current,
              state: "running",
              phase: "视频采样中",
              percent: Math.round(15 + ratio * 65),
              step: value,
              totalSteps: max,
              nodeId,
            };
          }
          if (nodeId === "32") {
            return {
              ...current,
              state: "running",
              phase: "RTX 视频超分中",
              percent: Math.round(88 + ratio * 8),
              nodeId,
            };
          }
          return current;
        });
        return;
      }

      if (message.type === "execution_error" && promptId) {
        const detail = friendlyGenerationError(String(data.exception_message || "生成失败"));
        if (isUpscale) {
          setUpscaleProgress((current) => current?.promptId === promptId
            ? { ...current, state: "error", phase: "超分失败", error: detail }
            : current);
          return;
        }
        setGenerationProgress((current) => current?.promptId === promptId
          ? { ...current, state: "error", phase: "生成失败", error: detail }
          : current);
        setHistory((current) => {
          const next = current.map((item) => item.promptId === promptId
            ? { ...item, status: "error", completed: true, completedAt: Date.now(), error: detail }
            : item);
          storeHistory(next);
          return next;
        });
        return;
      }

      if (message.type === "execution_success" && promptId) {
        if (isUpscale) {
          setUpscaleProgress((current) => current?.promptId === promptId
            ? { ...current, state: "running", phase: "正在登记超分结果", percent: 99 }
            : current);
        } else {
          setGenerationProgress((current) => current?.promptId === promptId
            ? { ...current, state: "running", phase: "正在登记生成结果", percent: 99 }
            : current);
        }
        void refresh();
        window.setTimeout(() => void refresh(), 800);
      }
    };

    if (status.comfyWebsocketUrl) {
      try {
        socket = new WebSocket(websocketUrl(status.comfyWebsocketUrl));
        socket.onmessage = (event) => {
          if (typeof event.data === "string") handleProgressMessage(event.data);
        };
      } catch {
        socket = null;
      }
    } else if (status.comfyProgressUrl) {
      progressEvents = new EventSource(status.comfyProgressUrl);
      progressEvents.onmessage = (event) => handleProgressMessage(event.data);
    }

    return () => {
      socket?.close();
      progressEvents?.close();
    };
  }, [refresh, status?.comfyProgressUrl, status?.comfyWebsocketUrl, status?.online]);

  useEffect(() => {
    if (!window.h3Desktop) return;
    Promise.all([window.h3Desktop.getInfo(), window.h3Desktop.listCustomLoras()]).then(([info, loras]) => {
      setDesktopInfo(info);
      setBackendUrl(info.comfyUrl);
      setBackendProfiles(info.backendProfiles);
      setSelectedBackendId(info.selectedBackendId);
      setAutoStartBackend(info.autoStartBackend);
      setCustomLoras(loras);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
      try {
        const localDraft = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) || "null") as Record<string, unknown> | null;
        const saved = window.h3Desktop ? await window.h3Desktop.loadDraft() || localDraft : localDraft;
        if (saved) {
          if (MODES.some((item) => item.id === saved.mode)) setMode(saved.mode as GenerationMode);
          if (typeof saved.resolution === "string" && (saved.resolution === "custom" || saved.resolution in RESOLUTIONS)) setResolution(saved.resolution as ResolutionKey);
          if (typeof saved.customWidth === "number") setCustomWidth(String(saved.customWidth));
          if (typeof saved.customHeight === "number") setCustomHeight(String(saved.customHeight));
          if (typeof saved.aspectRatio === "string" && saved.aspectRatio in ASPECT_RATIOS) setAspectRatio(saved.aspectRatio as AspectRatioKey);
          if (["cover", "stretch"].includes(String(saved.frameFit))) setFrameFit(saved.frameFit as FrameFit);
          if (typeof saved.steps === "number" && saved.steps >= 4 && saved.steps <= 30) setSteps(saved.steps);
          if (typeof saved.seconds === "number" && saved.seconds >= 1 && saved.seconds <= 15) setSeconds(saved.seconds);
          if (typeof saved.seed === "string") setSeed(saved.seed);
          if (typeof saved.randomSeed === "boolean") setRandomSeed(saved.randomSeed);
          if (typeof saved.sage === "boolean") setSage(saved.sage);
          if (typeof saved.spectrum === "boolean") setSpectrum(saved.spectrum);
          if (["none", "turbo4", "lightx2v-544p-v1", "lightx2v-768p-v1"].includes(String(saved.accelerationModel))) {
            setAccelerationModel(saved.accelerationModel as AccelerationModel);
          } else if (saved.turbo === true) {
            setAccelerationModel("turbo4");
          }
          if (Array.isArray(saved.selectedCustomLoraIds)) setSelectedCustomLoraIds(saved.selectedCustomLoraIds.filter((id): id is string => typeof id === "string"));
          else if (typeof saved.selectedCustomLoraId === "string" && saved.selectedCustomLoraId) setSelectedCustomLoraIds([saved.selectedCustomLoraId]);
          if (typeof saved.turboLowVram === "boolean") setTurboLowVram(saved.turboLowVram);
          if (typeof saved.secondPass === "boolean") setSecondPass(saved.secondPass);
          if (typeof saved.autoFaceRefine === "boolean") setAutoFaceRefine(saved.autoFaceRefine);
          if (typeof saved.rtxUpscale === "boolean") setRtxUpscale(saved.rtxUpscale);
          if ([1.5, 2, 3, 4].includes(Number(saved.rtxUpscaleScale))) setRtxUpscaleScale(Number(saved.rtxUpscaleScale));
          if (["LOW", "MEDIUM", "HIGH", "ULTRA"].includes(String(saved.rtxUpscaleQuality))) setRtxUpscaleQuality(saved.rtxUpscaleQuality as "LOW" | "MEDIUM" | "HIGH" | "ULTRA");
          if (typeof saved.cropDelivery === "boolean") setCropDelivery(saved.cropDelivery);
          if (typeof saved.title === "string") setTitle(saved.title);
          if (typeof saved.prompt === "string") setPrompt(saved.prompt);
          if (["preview", "standard", "balanced", "fast", "custom"].includes(String(saved.qualityPreset))) setQualityPreset(saved.qualityPreset as QualityPreset);
          if (Array.isArray(saved.draftReferences)) await restoreDraftReferences(saved.draftReferences as Array<Record<string, unknown>>);
        }
      } catch {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } finally {
        setDraftReady(true);
      }
      })();
    }, 0);
    return () => window.clearTimeout(timer);
  // The durable draft is intentionally restored once before autosave is enabled.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    const timer = window.setTimeout(() => { void persistDraftNow(); }, 250);
    return () => window.clearTimeout(timer);
  // All serializable draft fields are listed explicitly; the helper is deliberately not a hook dependency.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accelerationModel, aspectRatio, cropDelivery, customHeightNumber, customWidthNumber, draftReady, firstFrame, firstLastFirstFrame, frameFit, lastFrame, mode, prompt, qualityPreset, randomSeed, referenceAudios, referenceFiles, referenceVideos, resolution, rtxUpscale, rtxUpscaleQuality, rtxUpscaleScale, sage, secondPass, autoFaceRefine, seconds, seed, selectedCustomLoraIds, spectrum, steps, title, turboLowVram]);

  function currentDraftPayload() {
    const draftReferences = [
      firstFrame?.draftStored ? { stored: firstFrame.draftStored, role: "first", kind: "image", originalName: firstFrame.file.name, width: firstFrame.width, height: firstFrame.height } : null,
      firstLastFirstFrame?.draftStored ? { stored: firstLastFirstFrame.draftStored, role: "first-last-first", kind: "image", originalName: firstLastFirstFrame.file.name, width: firstLastFirstFrame.width, height: firstLastFirstFrame.height } : null,
      lastFrame?.draftStored ? { stored: lastFrame.draftStored, role: "last", kind: "image", originalName: lastFrame.file.name, width: lastFrame.width, height: lastFrame.height } : null,
      ...referenceFiles.flatMap((asset) => asset.draftStored ? [{ stored: asset.draftStored, role: "reference-image", kind: "image", originalName: asset.file.name, width: asset.width, height: asset.height }] : []),
      ...referenceVideos.flatMap((asset) => asset.draftStored ? [{ stored: asset.draftStored, role: "reference-video", kind: "video", originalName: asset.file.name, width: asset.width, height: asset.height, duration: asset.duration, normalizedFrames: asset.normalizedFrames, useAudio: asset.useAudio }] : []),
      ...referenceAudios.flatMap((asset) => asset.draftStored ? [{ stored: asset.draftStored, role: "reference-audio", kind: "audio", originalName: asset.file.name, duration: asset.duration }] : []),
    ].filter(Boolean);
    return {
      mode,
      resolution,
      customWidth: customWidthNumber,
      customHeight: customHeightNumber,
      aspectRatio,
      frameFit,
      steps,
      seconds,
      seed,
      randomSeed,
      sage,
      spectrum,
      turbo,
      accelerationModel,
      selectedCustomLoraIds,
      turboLowVram,
      secondPass,
      autoFaceRefine,
      rtxUpscale,
      rtxUpscaleScale,
      rtxUpscaleQuality,
      cropDelivery,
      title,
      prompt,
      qualityPreset,
      draftReferences,
      savedAt: new Date().toISOString(),
    };
  }

  async function persistDraftNow() {
    const draft = currentDraftPayload();
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    if (window.h3Desktop) await window.h3Desktop.saveDraft(draft);
  }

  async function restoreDraftReferences(items: Array<Record<string, unknown>>) {
    const restoredImages: ImageAsset[] = [];
    const restoredVideos: ReferenceVideoAsset[] = [];
    const restoredAudios: ReferenceAudioAsset[] = [];
    for (const item of items) {
      const stored = String(item.stored || "");
      const kind = String(item.kind || "");
      const role = String(item.role || "");
      if (!stored || !["image", "video", "audio"].includes(kind)) continue;
      const reference: HistoryReference = { filename: stored, subfolder: "", type: "asset", label: role, kind: kind as "image" | "video" | "audio", originalName: String(item.originalName || stored) };
      const file = await fileFromHistoryReference(reference);
      if (kind === "image") {
        const asset = registerAsset({ ...(await inspectImage(file)), draftStored: stored });
        if (role === "first") setFirstFrame(asset);
        else if (role === "first-last-first") setFirstLastFirstFrame(asset);
        else if (role === "last") setLastFrame(asset);
        else restoredImages.push(asset);
      } else if (kind === "video") {
        const asset = { ...(await inspectReferenceVideo(file)), draftStored: stored, useAudio: Boolean(item.useAudio) };
        assetUrlsRef.current.add(asset.previewUrl);
        restoredVideos.push(asset);
      } else {
        const asset = { ...(await inspectReferenceAudio(file)), draftStored: stored };
        assetUrlsRef.current.add(asset.previewUrl);
        restoredAudios.push(asset);
      }
    }
    setReferenceFiles(restoredImages);
    setReferenceVideos(restoredVideos);
    setReferenceAudios(restoredAudios);
  }

  useEffect(() => {
    const urls = assetUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  async function saveBackendUrl() {
    if (!window.h3Desktop) return;
    setSettingsError("");
    try {
      await window.h3Desktop.setComfyUrl(backendUrl);
    } catch (saveError) {
      setSettingsError(saveError instanceof Error ? saveError.message : "地址保存失败");
    }
  }

  async function detectLocalBackends() {
    if (!window.h3Desktop) return;
    setSettingsError("");
    setBackendAction("detect");
    try {
      const candidates = await window.h3Desktop.detectComfyUi();
      setDetectedBackends(candidates);
      if (candidates.length === 0) setSettingsError("没有检测到正在运行的 ComfyUI，请先选择启动程序或手动启动后端");
    } catch (detectError) {
      setSettingsError(detectError instanceof Error ? detectError.message : "检测 ComfyUI 失败");
    } finally {
      setBackendAction("");
    }
  }

  async function chooseBackendLauncher() {
    if (!window.h3Desktop) return;
    setSettingsError("");
    try {
      const result = await window.h3Desktop.chooseBackendLauncher();
      setBackendProfiles(result.backendProfiles);
      setSelectedBackendId(result.selectedBackendId);
    } catch (launcherError) {
      setSettingsError(launcherError instanceof Error ? launcherError.message : "选择启动程序失败");
    }
  }

  async function selectBackendProfile(profileId: string) {
    if (!window.h3Desktop) return;
    setSettingsError("");
    try {
      await window.h3Desktop.selectBackendProfile(profileId);
      setSelectedBackendId(profileId);
      const profile = backendProfiles.find((item) => item.id === profileId);
      if (profile) setBackendUrl(profile.url);
    } catch (selectError) {
      setSettingsError(selectError instanceof Error ? selectError.message : "后端配置选择失败");
    }
  }

  async function removeBackendProfile(profileId: string) {
    if (!window.h3Desktop) return;
    setSettingsError("");
    try {
      const result = await window.h3Desktop.removeBackendProfile(profileId);
      setBackendProfiles(result.backendProfiles);
      setSelectedBackendId(result.selectedBackendId);
      const next = result.backendProfiles.find((profile) => profile.id === result.selectedBackendId);
      if (next) setBackendUrl(next.url);
      if (!result.selectedBackendId) setAutoStartBackend(false);
    } catch (removeError) {
      setSettingsError(removeError instanceof Error ? removeError.message : "删除后端配置失败");
    }
  }

  async function updateAutoStartBackend(enabled: boolean) {
    if (!window.h3Desktop) return;
    setAutoStartBackend(enabled);
    try {
      await window.h3Desktop.setAutoStartBackend(enabled);
    } catch (autoStartError) {
      setAutoStartBackend(!enabled);
      setSettingsError(autoStartError instanceof Error ? autoStartError.message : "自动启动设置保存失败");
    }
  }

  async function chooseOutputDirectory() {
    if (!window.h3Desktop || !desktopInfo) return;
    setSettingsError("");
    setBackendAction("output");
    try {
      const output = await window.h3Desktop.chooseOutputDirectory();
      setDesktopInfo({ ...desktopInfo, output });
      setSettingsError(output.custom ? "新输出目录已经生效" : "输出目录未更改");
      await refresh();
    } catch (outputError) {
      setSettingsError(outputError instanceof Error ? outputError.message : "输出目录修改失败");
    } finally {
      setBackendAction("");
    }
  }

  async function resetOutputDirectory() {
    if (!window.h3Desktop || !desktopInfo) return;
    setSettingsError("");
    setBackendAction("output");
    try {
      const output = await window.h3Desktop.resetOutputDirectory();
      setDesktopInfo({ ...desktopInfo, output });
      setSettingsError("已经恢复配套 ComfyUI 的默认输出目录");
      await refresh();
    } catch (outputError) {
      setSettingsError(outputError instanceof Error ? outputError.message : "默认输出目录恢复失败");
    } finally {
      setBackendAction("");
    }
  }

  async function scanOutputVideos() {
    if (!window.h3Desktop) return;
    setSettingsError("");
    setBackendAction("scan");
    try {
      const scanned = (await window.h3Desktop.scanOutputVideos()) as HistoryItem[];
      const knownFiles = new Set(history.map((item) => `${item.subfolder}/${item.filename}`.toLowerCase()));
      const recovered = scanned.filter((item) => !knownFiles.has(`${item.subfolder}/${item.filename}`.toLowerCase()));
      const next = mergeHistoryItems(recovered, history);
      setHistory(next);
      storeHistory(next);
      setSettingsError(recovered.length ? `已从当前输出目录恢复 ${recovered.length} 条视频记录` : "当前输出目录没有需要恢复的新视频");
    } catch (scanError) {
      setSettingsError(scanError instanceof Error ? scanError.message : "扫描输出目录失败");
    } finally {
      setBackendAction("");
    }
  }

  async function startAndConnectBackend(profileId = selectedBackendId) {
    if (!window.h3Desktop) return;
    if (!profileId) {
      setSettingsError("请先选择这套 ComfyUI 的 .exe、.bat 或 .cmd 启动程序");
      return;
    }
    setSettingsError("");
    setBackendAction("start");
    setSelectedBackendId(profileId);
    try {
      await persistDraftNow();
      const candidate = await window.h3Desktop.startBackend(profileId);
      setBackendUrl(candidate.url);
      await window.h3Desktop.setComfyUrl(candidate.url);
    } catch (startError) {
      setSettingsError(startError instanceof Error ? startError.message : "ComfyUI 启动失败");
      setBackendAction("");
    }
  }

  async function stopCurrentBackend() {
    if (!window.h3Desktop) return;
    if ((status?.running || 0) > 0 || (status?.pending || 0) > 0) {
      setSettingsError(`后端仍有任务：运行 ${status?.running || 0}、等待 ${status?.pending || 0}；已拒绝关闭`);
      setSettingsOpen(true);
      return;
    }
    setSettingsError("");
    setBackendAction("stop");
    try {
      const result = await window.h3Desktop.stopBackend(selectedBackendId || undefined);
      setSettingsError(result.alreadyOffline ? "H3 后台已经离线" : "H3 后台已安全关闭，内存与显存正在释放");
      await refresh();
    } catch (stopError) {
      setSettingsError(stopError instanceof Error ? stopError.message : "ComfyUI 关闭失败");
      setSettingsOpen(true);
    } finally {
      setBackendAction("");
    }
  }

  async function connectDetectedBackend(url: string) {
    if (!window.h3Desktop) return;
    setSettingsError("");
    setBackendUrl(url);
    try {
      await window.h3Desktop.setComfyUrl(url);
    } catch (connectError) {
      setSettingsError(connectError instanceof Error ? connectError.message : "连接地址保存失败");
    }
  }

  function registerAsset(asset: ImageAsset) {
    assetUrlsRef.current.add(asset.previewUrl);
    return asset;
  }

  function disposeAsset(asset: ImageAsset | null) {
    if (!asset) return;
    URL.revokeObjectURL(asset.previewUrl);
    assetUrlsRef.current.delete(asset.previewUrl);
    if (previewAsset?.id === asset.id) setPreviewAsset(null);
  }

  function disposeReferenceMedia(asset: ReferenceVideoAsset | ReferenceAudioAsset | null) {
    if (!asset) return;
    URL.revokeObjectURL(asset.previewUrl);
    assetUrlsRef.current.delete(asset.previewUrl);
  }

  async function prepareAsset(file: File, label: string) {
    try {
      const asset = registerAsset(await inspectImage(file));
      const persisted = await persistDraftAsset(asset);
      setError("");
      return persisted;
    } catch (assetError) {
      setError(`${label}：${assetError instanceof Error ? assetError.message : "图片读取失败"}`);
      return null;
    }
  }

  async function persistDraftAsset<T extends ImageAsset | ReferenceVideoAsset | ReferenceAudioAsset>(asset: T): Promise<T> {
    if (!window.h3Desktop || asset.draftStored) return asset;
    const saved = await window.h3Desktop.saveDraftAsset({ name: asset.file.name, bytes: await asset.file.arrayBuffer() });
    return { ...asset, draftStored: saved.stored };
  }

  async function uploadFile(file: File, stage: string, kind: "image" | "video" | "audio" = "image") {
    setSubmissionStage(stage);
    const data = new FormData();
    data.append("file", file);
    data.append("kind", kind);
    const response = await fetch("/api/upload", { method: "POST", body: data });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "上传失败");
    return result as UploadResult;
  }

  async function selectFirstFrame(file: File | undefined) {
    if (!file) return;
    const targetMode = mode === "first-last" ? "first-last" : "first";
    const asset = await prepareAsset(file, "首帧");
    if (!asset) {
      if (firstFrameInputRef.current) firstFrameInputRef.current.value = "";
      return;
    }
    if (targetMode === "first-last") {
      disposeAsset(firstLastFirstFrame);
      setFirstLastFirstFrame(asset);
    } else {
      disposeAsset(firstFrame);
      setFirstFrame(asset);
    }
  }

  async function selectLastFrame(file: File | undefined) {
    if (!file) return;
    const asset = await prepareAsset(file, "尾帧");
    if (!asset) {
      if (lastFrameInputRef.current) lastFrameInputRef.current.value = "";
      return;
    }
    disposeAsset(lastFrame);
    setLastFrame(asset);
  }

  async function selectReferenceFiles(files: File[]) {
    const remaining = 9 - referenceFiles.length;
    if (remaining <= 0) {
      setError("参考图片最多九张，请先删除一张再添加");
      return;
    }
    const selectedFiles = files.slice(0, remaining);
    const prepared: ImageAsset[] = [];
    for (const file of selectedFiles) {
      const asset = await prepareAsset(file, `参考图 ${file.name}`);
      if (!asset) {
        prepared.forEach(disposeAsset);
        if (referenceInputRef.current) referenceInputRef.current.value = "";
        return;
      }
      prepared.push(asset);
    }
    setReferenceFiles((current) => [...current, ...prepared]);
    setMessage(files.length > remaining ? `已添加${remaining}张，参考图片最多九张` : "");
  }

  async function selectReferenceVideos(files: File[]) {
    const remaining = 3 - referenceVideos.length;
    if (remaining <= 0) {
      setError("参考视频最多三个，请先删除一个再添加");
      return;
    }
    const prepared: ReferenceVideoAsset[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        const asset = await persistDraftAsset(await inspectReferenceVideo(file));
        assetUrlsRef.current.add(asset.previewUrl);
        prepared.push(asset);
      } catch (mediaError) {
        prepared.forEach(disposeReferenceMedia);
        setError(`参考视频 ${file.name}：${mediaError instanceof Error ? mediaError.message : "读取失败"}`);
        return;
      }
    }
    const nextVideos = [...referenceVideos, ...prepared];
    remapVideoAndAudioReferences(nextVideos, referenceAudios);
    setReferenceVideos(nextVideos);
    setError("");
    setMessage(files.length > remaining ? `已添加${remaining}个，参考视频最多三个` : "");
  }

  async function selectReferenceAudios(files: File[]) {
    const remaining = 3 - referenceAudios.length;
    if (remaining <= 0) {
      setError("独立参考音频最多三个，请先删除一个再添加");
      return;
    }
    const prepared: ReferenceAudioAsset[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        const asset = await persistDraftAsset(await inspectReferenceAudio(file));
        assetUrlsRef.current.add(asset.previewUrl);
        prepared.push(asset);
      } catch (mediaError) {
        prepared.forEach(disposeReferenceMedia);
        setError(`参考音频 ${file.name}：${mediaError instanceof Error ? mediaError.message : "读取失败"}`);
        return;
      }
    }
    setReferenceAudios((current) => [...current, ...prepared]);
    setError("");
    setMessage(files.length > remaining ? `已添加${remaining}个，独立参考音频最多三个` : "");
  }

  async function selectMixedReferences(files: File[]) {
    const images = files.filter((file) => supportedImage(file));
    const videos = files.filter((file) => supportedExtension(file, VIDEO_EXTENSIONS));
    const audios = files.filter((file) => supportedExtension(file, AUDIO_EXTENSIONS));
    if (images.length) await selectReferenceFiles(images);
    if (videos.length) await selectReferenceVideos(videos);
    if (audios.length) await selectReferenceAudios(audios);
    if (images.length + videos.length + audios.length !== files.length) setError("部分文件格式不受支持，已跳过");
  }

  async function openManagedMedia(item: Pick<LongVideoMedia, "filename" | "subfolder" | "type" | "outputDirectory">, reveal = false) {
    if (!window.h3Desktop) {
      setError("浏览器模式无法打开本地文件，请使用桌面客户端");
      return;
    }
    try {
      const media = {
        filename: item.filename,
        subfolder: item.subfolder,
        type: item.type,
        outputDirectory: item.outputDirectory,
      };
      if (reveal) await window.h3Desktop.showMediaInFolder(media);
      else await window.h3Desktop.openMediaFile(media);
      setError("");
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "无法打开视频文件");
    }
  }

  async function openHistoryMedia(item: HistoryItem, reveal = false) {
    await openManagedMedia({ filename: item.filename, subfolder: item.subfolder, type: "output", outputDirectory: item.outputDirectory }, reveal);
  }

  function restoreLongVideoProject(project: LongVideoProject, mode: LongVideoRestoreRequest["mode"]) {
    setLongVideoRestore({ key: crypto.randomUUID(), project, mode });
    setView("long");
    setMessage(mode === "assemble" ? "已载入现有分段，正在提交最终合并" : "已载入长视频项目，请在导演台确认后继续");
  }

  async function openUpscaleMedia(item: UpscaleHistoryItem, reveal = false) {
    if (!window.h3Desktop) {
      setError("浏览器模式无法打开本地文件，请使用桌面客户端");
      return;
    }
    try {
      if (reveal) await window.h3Desktop.showMediaInFolder(item);
      else await window.h3Desktop.openMediaFile(item);
      setError("");
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "无法打开超分视频");
    }
  }

  function chooseUpscaleFile(file: File | null) {
    if (!file) return;
    if (!supportedExtension(file, VIDEO_EXTENSIONS)) {
      setError("独立超分仅支持MP4、MOV、WEBM和MKV视频");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setError("独立超分输入视频当前不能超过250MB");
      return;
    }
    if (upscalePreviewUrl) {
      URL.revokeObjectURL(upscalePreviewUrl);
      assetUrlsRef.current.delete(upscalePreviewUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    assetUrlsRef.current.add(previewUrl);
    setUpscaleFile(file);
    setUpscalePreviewUrl(previewUrl);
    setError("");
  }

  async function prepareUpscaleFromHistory(item: HistoryItem) {
    try {
      setHistoryBusy(item.promptId);
      const response = await fetch(mediaUrl(item));
      if (!response.ok) throw new Error("读取历史视频失败");
      const blob = await response.blob();
      chooseUpscaleFile(new File([blob], item.filename || "history-video.mp4", { type: blob.type || "video/mp4" }));
      setView("upscale");
      setMessage("已把历史视频加入独立超分工作台");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (prepareError) {
      setError(prepareError instanceof Error ? prepareError.message : "读取历史视频失败");
    } finally {
      setHistoryBusy("");
    }
  }

  async function submitStandaloneUpscale() {
    if (!upscaleFile) {
      setError("请先选择一个视频");
      return;
    }
    if (!capabilities?.videoSuperResolutionAvailable) {
      setError("当前后端没有可用的视频超分模型或运行时");
      return;
    }
    setUpscaleBusy(true);
    setError("");
    setMessage("");
    try {
      const upload = new FormData();
      upload.append("file", upscaleFile);
      upload.append("kind", "video");
      const uploadResponse = await fetch("/api/upload", { method: "POST", body: upload });
      const uploaded = await uploadResponse.json();
      if (!uploadResponse.ok || !uploaded.ok) throw new Error(uploaded.error || "视频上传到后端失败");
      const response = await fetch("/api/upscale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storedVideo: uploaded.stored, title: upscaleFile.name.replace(/\.[^.]+$/, ""), scale: standaloneUpscaleScale, quality: standaloneUpscaleQuality }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "超分任务提交失败");
      const submittedAt = Date.now();
      jobKindsRef.current[result.promptId] = "upscale";
      setUpscaleProgress({
        promptId: result.promptId,
        state: "queued",
        phase: (status?.running || 0) > 0 || (status?.pending || 0) > 0 ? "排队等待中" : "正在准备超分",
        percent: 3,
        startedAt: submittedAt,
        nodeId: "",
        source: uploaded.stored,
        scale: standaloneUpscaleScale,
        quality: standaloneUpscaleQuality,
        queuePosition: Math.max(1, (status?.running || 0) + (status?.pending || 0) + 1),
        error: "",
      });
      setProgressClock(submittedAt);
      setMessage(`视频超分任务已提交 · ${standaloneUpscaleScale}×`);
      await refresh();
    } catch (upscaleError) {
      setError(friendlyUpscaleError(upscaleError instanceof Error ? upscaleError.message : "超分任务提交失败"));
    } finally {
      setUpscaleBusy(false);
    }
  }

  async function ingestImages(target: ImageIngestTarget, incoming: File[]) {
    const files = incoming.map(normalizeIncomingImage);
    if (files.length === 0) return;

    if (target === "first") {
      await selectFirstFrame(files[0]);
      setMessage("图片已放入首帧");
      return;
    }
    if (target === "last") {
      await selectLastFrame(files[0]);
      setMessage("图片已放入尾帧");
      return;
    }
    if (target === "reference") {
      await selectReferenceFiles(files);
      setMessage("图片已添加到参考图");
      return;
    }

    if (mode === "reference") {
      await selectReferenceFiles(files);
      setMessage("已从提示词框添加参考图");
    } else if (mode === "first-last") {
      if (files.length >= 2) {
        await selectFirstFrame(files[0]);
        await selectLastFrame(files[1]);
        setMessage("已从提示词框设置首帧和尾帧");
      } else if (!firstLastFirstFrame) {
        await selectFirstFrame(files[0]);
        setMessage("已从提示词框设置首帧");
      } else if (!lastFrame) {
        await selectLastFrame(files[0]);
        setMessage("已从提示词框设置尾帧");
      } else {
        await selectFirstFrame(files[0]);
        setMessage("首尾帧已存在，本次图片已替换首帧");
      }
    } else {
      if (mode === "text") setMode("first");
      await selectFirstFrame(files[0]);
      setMessage(mode === "text" ? "已切换到首帧模式并放入图片" : "已从提示词框替换首帧");
    }
  }

  function handleImageDrag(event: DragEvent<HTMLElement>, target: ImageIngestTarget) {
    if (!transferMayContainImage(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragTarget(target);
  }

  function handleReferenceDrag(event: DragEvent<HTMLElement>) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragTarget("reference");
  }

  function handleReferenceDrop(event: DragEvent<HTMLElement>) {
    const files = Array.from(event.dataTransfer.files);
    setDragTarget(null);
    if (!files.length) return;
    event.preventDefault();
    void selectMixedReferences(files);
  }

  function handleImageDrop(event: DragEvent<HTMLElement>, target: ImageIngestTarget) {
    const files = transferImageFiles(event.dataTransfer);
    setDragTarget(null);
    if (files.length === 0) return;
    event.preventDefault();
    void ingestImages(target, files);
  }

  function handleImagePaste(event: ClipboardEvent<HTMLElement>, target: ImageIngestTarget) {
    const files = transferImageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    void ingestImages(target, files);
  }

  function clearFirstFrame() {
    if (mode === "first-last") {
      disposeAsset(firstLastFirstFrame);
      setFirstLastFirstFrame(null);
    } else {
      disposeAsset(firstFrame);
      setFirstFrame(null);
    }
    if (firstFrameInputRef.current) firstFrameInputRef.current.value = "";
  }

  function clearLastFrame() {
    disposeAsset(lastFrame);
    setLastFrame(null);
    if (lastFrameInputRef.current) lastFrameInputRef.current.value = "";
  }

  function clearReferenceFiles() {
    referenceFiles.forEach(disposeAsset);
    setReferenceFiles([]);
    setPrompt((current) => remapPictureReferences(current, referenceFiles.map(() => null)));
    setPictureMention(null);
    if (referenceInputRef.current) referenceInputRef.current.value = "";
  }

  function clearAllReferences() {
    const oldAudioCount = referenceVideoAudioCount + referenceAudios.length;
    clearReferenceFiles();
    referenceVideos.forEach(disposeReferenceMedia);
    referenceAudios.forEach(disposeReferenceMedia);
    setReferenceVideos([]);
    setReferenceAudios([]);
    setPrompt((current) => remapReferenceMentions(
      remapReferenceMentions(current, "Video", referenceVideos.map(() => null)),
      "Audio",
      Array.from({ length: oldAudioCount }, () => null),
    ));
    if (referenceVideoInputRef.current) referenceVideoInputRef.current.value = "";
    if (referenceAudioInputRef.current) referenceAudioInputRef.current.value = "";
  }

  function removeReference(index: number) {
    const asset = referenceFiles[index];
    disposeAsset(asset);
    setReferenceFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setPrompt((current) => remapPictureReferences(
      current,
      referenceFiles.map((_, oldIndex) => oldIndex === index ? null : oldIndex < index ? oldIndex + 1 : oldIndex),
    ));
    setPictureMention(null);
  }

  function moveReference(index: number, offset: -1 | 1) {
    const nextIndex = index + offset;
    if (nextIndex < 0 || nextIndex >= referenceFiles.length) return;
    setReferenceFiles((current) => {
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
    setPrompt((current) => remapPictureReferences(
      current,
      referenceFiles.map((_, oldIndex) => oldIndex === index ? nextIndex + 1 : oldIndex === nextIndex ? index + 1 : oldIndex + 1),
    ));
    setPictureMention(null);
  }

  function removeReferenceVideo(index: number) {
    const nextVideos = referenceVideos.filter((_, itemIndex) => itemIndex !== index);
    disposeReferenceMedia(referenceVideos[index]);
    remapVideoAndAudioReferences(nextVideos, referenceAudios);
    setReferenceVideos(nextVideos);
  }

  function moveReferenceVideo(index: number, offset: -1 | 1) {
    const nextIndex = index + offset;
    if (nextIndex < 0 || nextIndex >= referenceVideos.length) return;
    const next = [...referenceVideos];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    remapVideoAndAudioReferences(next, referenceAudios);
    setReferenceVideos(next);
  }

  function toggleReferenceVideoAudio(index: number) {
    const next = referenceVideos.map((asset, assetIndex) => assetIndex === index ? { ...asset, useAudio: !asset.useAudio } : asset);
    remapVideoAndAudioReferences(next, referenceAudios);
    setReferenceVideos(next);
  }

  function removeReferenceAudio(index: number) {
    const nextAudios = referenceAudios.filter((_, itemIndex) => itemIndex !== index);
    disposeReferenceMedia(referenceAudios[index]);
    remapVideoAndAudioReferences(referenceVideos, nextAudios);
    setReferenceAudios(nextAudios);
  }

  function moveReferenceAudio(index: number, offset: -1 | 1) {
    const nextIndex = index + offset;
    if (nextIndex < 0 || nextIndex >= referenceAudios.length) return;
    const next = [...referenceAudios];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    remapVideoAndAudioReferences(referenceVideos, next);
    setReferenceAudios(next);
  }

  function remapVideoAndAudioReferences(nextVideos: ReferenceVideoAsset[], nextAudios: ReferenceAudioAsset[]) {
    const oldVideoIds = referenceVideos.map((asset) => asset.id);
    const nextVideoIds = nextVideos.map((asset) => asset.id);
    const oldAudioIds = [
      ...referenceVideos.filter((asset) => asset.useAudio).map((asset) => `video:${asset.id}`),
      ...referenceAudios.map((asset) => `audio:${asset.id}`),
    ];
    const nextAudioIds = [
      ...nextVideos.filter((asset) => asset.useAudio).map((asset) => `video:${asset.id}`),
      ...nextAudios.map((asset) => `audio:${asset.id}`),
    ];
    setPrompt((current) => remapReferenceMentions(
      remapReferenceMentions(current, "Video", oldVideoIds.map((id) => {
        const nextIndex = nextVideoIds.indexOf(id);
        return nextIndex < 0 ? null : nextIndex + 1;
      })),
      "Audio",
      oldAudioIds.map((id) => {
        const nextIndex = nextAudioIds.indexOf(id);
        return nextIndex < 0 ? null : nextIndex + 1;
      }),
    ));
    setPictureMention(null);
  }

  function insertReferenceTag(type: "Picture" | "Video" | "Audio", index: number) {
    const tag = `<${type} ${index + 1}>`;
    const input = promptRef.current;
    const start = input?.selectionStart ?? prompt.length;
    const end = input?.selectionEnd ?? prompt.length;
    const before = prompt.slice(0, start);
    const after = prompt.slice(end);
    const leftSpace = before && !/\s$/.test(before) ? " " : "";
    const rightSpace = after && !/^\s/.test(after) ? " " : "";
    const nextPrompt = `${before}${leftSpace}${tag}${rightSpace}${after}`;
    setPrompt(nextPrompt);
    window.requestAnimationFrame(() => {
      const cursor = before.length + leftSpace.length + tag.length + rightSpace.length;
      input?.focus();
      input?.setSelectionRange(cursor, cursor);
    });
  }


  function insertPictureTag(index: number) {
    insertReferenceTag("Picture", index);
  }

  function updatePictureMention(value: string, cursor: number) {
    if (mode !== "reference") {
      setPictureMention(null);
      return;
    }
    const mention = findReferenceMention(value, cursor);
    if (!mention) {
      setPictureMention(null);
      return;
    }
    setPictureMention(mention);
    setPictureMentionSelection(0);
  }

  function selectReferenceMention(kind: ReferenceMentionKind, label: string, index: number) {
    if (!pictureMention) return;
    const token = `@${label}${index + 1}`;
    const before = prompt.slice(0, pictureMention.start);
    const after = prompt.slice(pictureMention.end);
    const trailingSpace = after && !/^\s/.test(after) ? " " : "";
    const nextPrompt = `${before}${token}${trailingSpace}${after}`;
    const cursor = before.length + token.length + trailingSpace.length;
    setPrompt(nextPrompt);
    setPictureMention(null);
    window.requestAnimationFrame(() => {
      promptRef.current?.focus();
      promptRef.current?.setSelectionRange(cursor, cursor);
    });
  }

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!pictureMention) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setPictureMention(null);
      return;
    }
    if (!referenceMentionOptions.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setPictureMentionSelection((current) => (current + direction + referenceMentionOptions.length) % referenceMentionOptions.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = referenceMentionOptions[pictureMentionSelection] || referenceMentionOptions[0];
      selectReferenceMention(option.kind, option.label, option.index);
    }
  }

  function applyQualityPreset(preset: Exclude<QualityPreset, "custom">) {
    if (preset === "fast" && !capabilities?.turboReady) {
      setError("当前后端未检测到完整的 Turbo 节点与 LoRA，暂时不能使用极速档");
      return;
    }
    if (preset === "preview") {
      if (!capabilities) {
        setError("正在检测后端加速能力，请稍后再点快速预览");
        return;
      }
      const previewAcceleration: AccelerationModel = capabilities.turboReady
        ? "turbo4"
        : capabilities.lightx2v544Ready && mode !== "reference"
          ? "lightx2v-544p-v1"
          : "none";
      setResolution("480p");
      setSeconds(4);
      setAccelerationModel(previewAcceleration);
      setSteps(previewAcceleration === "turbo4" ? 4 : previewAcceleration === "lightx2v-544p-v1" ? 8 : 5);
      setSage(capabilities.sageAvailable && !capabilities.ggufMode);
      setSpectrum(false);
      setTurboLowVram(previewAcceleration === "turbo4" && is8GbProfile);
      setSelectedCustomLoraIds([]);
      setSecondPass(false);
      setRtxUpscale(false);
      setCropDelivery(false);
      setQualityPreset("preview");
      setError("");
      return;
    }
    setQualityPreset(preset);
    setAccelerationModel(preset === "fast" ? "turbo4" : "none");
    setSpectrum(preset !== "fast");
    setSteps(preset === "standard" ? 20 : preset === "balanced" ? 10 : 6);
    setTurboLowVram(preset === "fast");
    setError("");
  }

  async function importCustomLora() {
    if (!window.h3Desktop) {
      setError("本地 LoRA 导入仅在 PRISM H3 桌面版中提供");
      return;
    }
    setLoraBusy("import");
    setError("");
    setMessage("");
    try {
      const result = await window.h3Desktop.importCustomLora({
        displayName: loraImportName,
        category: loraImportCategory,
        strength: 1,
        triggerWords: loraImportTriggerWords,
        sourceNote: loraImportSource,
        licenseNote: loraImportLicense,
      });
      setCustomLoras(result.items);
      if (!result.canceled && result.item?.status === "ready") {
        setSelectedCustomLoraIds((current) => current.includes(result.item!.id) ? current : [...current, result.item!.id]);
        if (accelerationModel.startsWith("lightx2v-")) setAccelerationModel("none");
      }
      if (result.duplicate) setMessage("该 LoRA 已经导入，未重复复制文件");
      else if (result.item?.status === "pending") setMessage("文件已留存，但结构暂不能确认，因此不会进入生成链");
      else if (!result.canceled) setMessage("LoRA 已导入并通过 H3 结构检查");
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "LoRA 导入失败");
    } finally {
      setLoraBusy("");
    }
  }

  async function updateCustomLora(item: CustomLora, changes: Partial<Pick<CustomLora, "displayName" | "category" | "strength" | "triggerWords" | "sourceNote" | "licenseNote" | "enabled">>) {
    const optimistic = customLoras.map((current) => current.id === item.id ? { ...current, ...changes } : current);
    setCustomLoras(optimistic);
    if (!window.h3Desktop) return;
    setLoraBusy(item.id);
    try {
      setCustomLoras(await window.h3Desktop.updateCustomLora({ id: item.id, ...changes }));
      if (changes.enabled === false) setSelectedCustomLoraIds((current) => current.filter((id) => id !== item.id));
    } catch (updateError) {
      setCustomLoras(customLoras);
      setError(updateError instanceof Error ? updateError.message : "LoRA 设置保存失败");
    } finally {
      setLoraBusy("");
    }
  }

  async function deleteCustomLora(item: CustomLora) {
    if (!window.h3Desktop) return;
    if (!window.confirm(`确认删除“${item.displayName}”？LoRA 文件将移入 Windows 回收站，已有历史记录不会删除。`)) return;
    setLoraBusy(item.id);
    setError("");
    try {
      setCustomLoras(await window.h3Desktop.deleteCustomLora({ id: item.id }));
      setSelectedCustomLoraIds((current) => current.filter((id) => id !== item.id));
      setMessage("LoRA 已移入 Windows 回收站");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "LoRA 删除失败");
    } finally {
      setLoraBusy("");
    }
  }

  function insertLoraTriggerWords(item: CustomLora) {
    const words = item.triggerWords.trim();
    if (!words) return;
    setPrompt((current) => current.trim() ? `${current.trim()}，${words}` : words);
  }

  function applyAccelerationModel(model: AccelerationModel) {
    if (model === "turbo4" && !capabilities?.turboReady) return;
    if (model === "lightx2v-544p-v1" && (!capabilities?.lightx2v544Ready || mode === "reference")) return;
    if (model === "lightx2v-768p-v1" && (!capabilities?.lightx2v768Ready || mode === "reference")) return;
    if (model.startsWith("lightx2v-") && selectedCustomLoraIds.length) {
      setError("自定义 LoRA 暂未开放与 LightX2V 叠加；请先停用自定义 LoRA");
      return;
    }
    setAccelerationModel(model);
    setSpectrum(false);
    setQualityPreset("custom");
    if (model === "turbo4") setSteps(6);
    if (model === "none") setSteps(20);
    if (model === "turbo4") {
      setTurboLowVram(true);
    }
    if (model === "lightx2v-544p-v1") {
      setSteps(8);
      setResolution("480p");
    }
    if (model === "lightx2v-768p-v1") {
      setSteps(4);
      setResolution("720p");
    }
    setError("");
  }

  async function fileFromHistoryReference(reference: HistoryReference) {
    const response = await fetch(mediaUrl(reference), { cache: "no-store" });
    if (!response.ok) throw new Error(`${reference.label}的本地素材文件已不存在`);
    const blob = await response.blob();
    return new File([blob], reference.originalName || reference.filename, {
      type: blob.type,
    });
  }

  async function reuseHistoryItem(item: HistoryItem) {
    setHistoryBusy(item.promptId);
    setError("");
    setMessage("");
    const loadedImages: ImageAsset[] = [];
    const loadedVideos: ReferenceVideoAsset[] = [];
    const loadedAudios: ReferenceAudioAsset[] = [];
    try {
      let restoredFirst: ImageAsset | null = null;
      let restoredLast: ImageAsset | null = null;
      const restoredReferences: ImageAsset[] = [];
      const restoredVideos: ReferenceVideoAsset[] = [];
      const restoredAudios: ReferenceAudioAsset[] = [];
      for (const reference of item.references || []) {
        const file = await fileFromHistoryReference(reference);
        if ((reference.kind || "image") === "image") {
          const asset = registerAsset(await inspectImage(file));
          loadedImages.push(asset);
          if (reference.label === "首帧") restoredFirst = asset;
          else if (reference.label === "尾帧") restoredLast = asset;
          else restoredReferences.push(asset);
        } else if (reference.kind === "video") {
          const asset = await inspectReferenceVideo(file);
          asset.useAudio = reference.useAudio ?? true;
          if (reference.normalizedFrames) asset.normalizedFrames = reference.normalizedFrames;
          assetUrlsRef.current.add(asset.previewUrl);
          loadedVideos.push(asset);
          restoredVideos.push(asset);
        } else {
          const asset = await inspectReferenceAudio(file);
          assetUrlsRef.current.add(asset.previewUrl);
          loadedAudios.push(asset);
          restoredAudios.push(asset);
        }
      }

      if (item.mode === "first") disposeAsset(firstFrame);
      if (item.mode === "first-last") {
        disposeAsset(firstLastFirstFrame);
        disposeAsset(lastFrame);
      }
      referenceFiles.forEach(disposeAsset);
      referenceVideos.forEach(disposeReferenceMedia);
      referenceAudios.forEach(disposeReferenceMedia);
      if (item.mode === "first") setFirstFrame(restoredFirst);
      if (item.mode === "first-last") {
        setFirstLastFirstFrame(restoredFirst);
        setLastFrame(restoredLast);
      }
      setReferenceFiles(restoredReferences);
      setReferenceVideos(restoredVideos);
      setReferenceAudios(restoredAudios);
      setMode(item.mode);
      setPrompt(item.prompt);
      setResolution(item.resolution);
      if (item.customWidth) setCustomWidth(String(item.customWidth));
      if (item.customHeight) setCustomHeight(String(item.customHeight));
      setAspectRatio(item.aspectRatio || "16:9");
      setFrameFit(item.frameFit || "cover");
      setSteps(item.steps);
      setSeconds(Math.min(15, Math.max(1, Math.round(item.seconds))));
      setSeed(String(item.seed));
      setRandomSeed(false);
      setSage(item.sage ?? true);
      setSpectrum(Boolean(item.spectrum));
      setAccelerationModel(item.accelerationModel || (item.turbo ? "turbo4" : "none"));
      const reusableLoras = (item.customLoras || (item.customLora ? [item.customLora] : []))
        .map((savedLora) => customLoras.find((lora) => lora.loraName.replaceAll("\\", "/").toLowerCase() === savedLora.loraName.replaceAll("\\", "/").toLowerCase() && lora.enabled && lora.status === "ready"))
        .filter((lora): lora is CustomLora => Boolean(lora));
      setSelectedCustomLoraIds(reusableLoras.map((lora) => lora.id));
      setTurboLowVram(item.turboLowVram);
      setCropDelivery(item.cropDelivery);
      setAutoFaceRefine(Boolean(item.autoFaceRefine));
      setRtxUpscale(item.rtxUpscale);
      setRtxUpscaleScale(item.rtxUpscaleScale || 2);
      if (["LOW", "MEDIUM", "HIGH", "ULTRA"].includes(item.rtxUpscaleQuality)) {
        setRtxUpscaleQuality(item.rtxUpscaleQuality as "LOW" | "MEDIUM" | "HIGH" | "ULTRA");
      }
      const restoredAcceleration = item.accelerationModel || (item.turbo ? "turbo4" : "none");
      const preset = item.resolution === "480p" && item.seconds === 4 && !item.rtxUpscale && !item.spectrum && (
        (restoredAcceleration === "turbo4" && item.steps === 6) ||
        (restoredAcceleration === "lightx2v-544p-v1" && item.steps === 8) ||
        (restoredAcceleration === "none" && item.steps === 8)
      )
        ? "preview"
        : restoredAcceleration === "turbo4" && item.steps === 6 && !item.spectrum
          ? "fast"
          : !item.turbo && item.steps === 20 && item.spectrum
            ? "standard"
            : !item.turbo && item.steps === 10 && item.spectrum
              ? "balanced"
              : "custom";
      setQualityPreset(preset);
      setView("generate");
      setMessage(item.references?.length ? "已恢复提示词、参数和本地参考素材" : "已恢复该任务的提示词和参数");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (reuseError) {
      loadedImages.forEach(disposeAsset);
      loadedVideos.forEach(disposeReferenceMedia);
      loadedAudios.forEach(disposeReferenceMedia);
      setError(reuseError instanceof Error ? reuseError.message : "历史任务恢复失败");
    } finally {
      setHistoryBusy("");
    }
  }

  async function submitGeneration() {
    setError("");
    setMessage("");
    setSubmissionStage("正在检查参数…");
    if (!activeModeReady) {
      setError("当前 ComfyUI 后端缺少该模式所需的模型或节点");
      return;
    }
    if (selectedCustomLoraIds.length !== effectiveCustomLoras.length) {
      setError(capabilities?.ggufMode ? "当前 GGUF 运行档暂未开放自定义 LoRA" : "当前选择中存在不可用或分支不匹配的 LoRA，请检查状态或先切回原生/Turbo v4");
      return;
    }
    if (!prompt.trim()) {
      setError("请先填写提示词");
      return;
    }
    if (customSizeError) {
      setError(customSizeError);
      return;
    }
    if (mode === "first" && !activeFirstFrame) {
      setError("首帧模式需要上传首帧图片");
      return;
    }
    if (mode === "first-last" && (!activeFirstFrame || !lastFrame)) {
      setError("首尾帧模式需要同时上传首帧和尾帧");
      return;
    }
    if (mode === "reference" && referenceTotal === 0) {
      setError("全能参考模式至少需要上传一个图片、视频或音频素材");
      return;
    }
    const submissionPrompt = mode === "reference" ? compileReferenceMentions(prompt) : prompt;
    if (mode === "reference") {
      const pictureTags = [...submissionPrompt.matchAll(/<Picture\s+(\d+)>/gi)]
        .map((match) => Number(match[1]));
      const videoTags = [...submissionPrompt.matchAll(/<Video\s+(\d+)>/gi)].map((match) => Number(match[1]));
      const audioTags = [...submissionPrompt.matchAll(/<Audio\s+(\d+)>/gi)].map((match) => Number(match[1]));
      if (!pictureTags.length && !videoTags.length && !audioTags.length) {
        setError("请在提示词中插入至少一个 <Picture n>、<Video n> 或 <Audio n> 标签");
        return;
      }
      const unavailableTag = pictureTags.find((index) => index < 1 || index > referenceFiles.length);
      if (unavailableTag) {
        setError(`提示词使用了 <Picture ${unavailableTag}>，但当前只有${referenceFiles.length}张参考图`);
        return;
      }
      const unavailableVideoTag = videoTags.find((index) => index < 1 || index > referenceVideos.length);
      if (unavailableVideoTag) {
        setError(`提示词使用了 <Video ${unavailableVideoTag}>，但当前只有${referenceVideos.length}个参考视频`);
        return;
      }
      const audioCount = referenceVideoAudioCount + referenceAudios.length;
      const unavailableAudioTag = audioTags.find((index) => index < 1 || index > audioCount);
      if (unavailableAudioTag) {
        setError(`提示词使用了 <Audio ${unavailableAudioTag}>，但当前只有${audioCount}个视频原声或独立音频`);
        return;
      }
    }

    if (riskConfirmationRequired && !riskAcknowledged) {
      setError("当前参数存在较高显存风险，请先勾选“我已了解风险，仍然提交”");
      setSubmissionStage("");
      return;
    }
    const confirmRisk = riskAcknowledged;

    setBusy(true);
    try {
      let storedFirst: UploadResult | undefined;
      let storedLast: UploadResult | undefined;
      let storedReferences: UploadResult[] | undefined;
      let storedReferenceVideos: Array<{ upload: UploadResult; frames: number; useAudio: boolean }> | undefined;
      let storedReferenceAudios: UploadResult[] | undefined;
      if (activeFirstFrame && (mode === "first" || mode === "first-last")) {
        storedFirst = await uploadFile(activeFirstFrame.file, "正在上传首帧…");
      }
      if (lastFrame && mode === "first-last") {
        storedLast = await uploadFile(lastFrame.file, "正在上传尾帧…");
      }
      if (mode === "reference") {
        storedReferences = [];
        for (const [index, asset] of referenceFiles.slice(0, 9).entries()) {
          storedReferences.push(await uploadFile(
            asset.file,
            `正在上传参考图 ${index + 1}/${referenceFiles.length}…`,
          ));
        }
        storedReferenceVideos = [];
        for (const [index, asset] of referenceVideos.entries()) {
          const stored = await uploadFile(asset.file, `正在上传参考视频 ${index + 1}/${referenceVideos.length}…`, "video");
          storedReferenceVideos.push({ upload: stored, frames: asset.normalizedFrames, useAudio: asset.useAudio });
        }
        storedReferenceAudios = [];
        for (const [index, asset] of referenceAudios.entries()) {
          storedReferenceAudios.push(await uploadFile(asset.file, `正在上传参考音频 ${index + 1}/${referenceAudios.length}…`, "audio"));
        }
      }
      const resolvedSeed = randomSeed
        ? Math.floor(Math.random() * 4_294_967_295)
        : Number(seed);
      setSubmissionStage("素材就绪，正在加入生成队列…");
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          prompt: submissionPrompt,
          resolution,
          customWidth: resolution === "custom" ? customWidthNumber : undefined,
          customHeight: resolution === "custom" ? customHeightNumber : undefined,
          aspectRatio,
          frameFit,
          seconds,
          steps,
          seed: resolvedSeed,
          sage: effectiveSage,
          spectrum: effectiveSpectrum,
          turbo: effectiveTurbo,
          accelerationModel: effectiveAccelerationModel,
          customLoras: effectiveCustomLoras.map((lora) => ({
            id: lora.id,
            loraName: lora.loraName,
            displayName: lora.displayName,
            category: lora.category,
            targetBranch: lora.targetBranch as "fl2va" | "ref2va" | "h3",
            strength: lora.strength,
            triggerWords: lora.triggerWords,
            sha256: lora.sha256,
          })),
          turboLowVram,
          secondPass: effectiveSecondPass,
          autoFaceRefine,
          rtxUpscale: effectiveRtxUpscale,
          rtxUpscaleScale,
          rtxUpscaleQuality,
          title,
          cropDelivery,
          firstFrame: storedFirst?.stored,
          lastFrame: storedLast?.stored,
          referenceImages: storedReferences?.map((stored) => stored.stored),
          referenceVideos: storedReferenceVideos?.map((stored) => ({ file: stored.upload.stored, frames: stored.frames, useAudio: stored.useAudio })),
          referenceAudios: storedReferenceAudios?.map((stored) => stored.stored),
          confirmRisk,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "提交失败");
      if (randomSeed) setSeed(String(resolvedSeed));
      const submittedAt = Date.now();
      const submittedReferences = [
        storedFirst && activeFirstFrame ? referenceFromUpload(storedFirst, "首帧", "image", { width: activeFirstFrame.width, height: activeFirstFrame.height }) : null,
        storedLast && lastFrame ? referenceFromUpload(storedLast, "尾帧", "image", { width: lastFrame.width, height: lastFrame.height }) : null,
        ...(storedReferences || []).map((stored, index) => referenceFromUpload(stored, `参考图 ${index + 1}`, "image", {
          width: referenceFiles[index]?.width,
          height: referenceFiles[index]?.height,
        })),
        ...(storedReferenceVideos || []).map((stored, index) => referenceFromUpload(stored.upload, `参考视频 ${index + 1}`, "video", {
          width: referenceVideos[index]?.width,
          height: referenceVideos[index]?.height,
          duration: referenceVideos[index]?.duration,
          normalizedFrames: stored.frames,
          useAudio: stored.useAudio,
        })),
        ...(storedReferenceAudios || []).map((stored, index) => referenceFromUpload(stored, `独立参考音频 ${index + 1}`, "audio", {
          duration: referenceAudios[index]?.duration,
        })),
      ].filter((item): item is HistoryReference => Boolean(item));
      const submittedItem: HistoryItem = {
        promptId: result.promptId,
        status: "queued",
        completed: false,
        startedAt: submittedAt,
        completedAt: 0,
        error: "",
        mode,
        prompt,
        references: submittedReferences,
        resolution,
        customWidth: resolution === "custom" ? customWidthNumber : undefined,
        customHeight: resolution === "custom" ? customHeightNumber : undefined,
        aspectRatio,
        frameFit,
        steps,
        seed: resolvedSeed,
        sage: effectiveSage,
        spectrum: effectiveSpectrum,
        turbo: effectiveTurbo,
        accelerationModel: effectiveAccelerationModel,
        customLoras: effectiveCustomLoras,
        turboLowVram,
        secondPass: effectiveSecondPass,
        autoFaceRefine,
        cropDelivery,
        rtxUpscale: effectiveRtxUpscale,
        rtxUpscaleScale: effectiveRtxUpscale ? rtxUpscaleScale : 1,
        rtxUpscaleQuality: effectiveRtxUpscale ? rtxUpscaleQuality : "",
        width: finalOutputWidth,
        height: finalOutputHeight,
        frames: result.frames,
        seconds: result.actualSeconds,
        prefix: title,
        filename: "",
        subfolder: "",
        type: "output",
      };
      setHistory((current) => {
        const next = mergeHistoryItems([submittedItem], current);
        storeHistory(next);
        return next;
      });
      setGenerationProgress((current) => (status?.running ? current : {
        promptId: result.promptId,
        state: "queued",
        phase: "队列等待中",
        percent: 3,
        step: 0,
        totalSteps: steps,
        startedAt: submittedAt,
        nodeId: "",
        error: "",
      }));
      setProgressClock(submittedAt);
      setMessage(
        `任务已进入队列：${result.frames}帧，实际约 ${result.actualSeconds.toFixed(2)} 秒`,
      );
      await refresh();
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "提交失败");
    } finally {
      setBusy(false);
      setSubmissionStage("");
    }
  }

  function markTasksCancelled(promptIds: string[]) {
    const completedAt = Date.now();
    setHistory((current) => {
      const next = current.map((item) => promptIds.includes(item.promptId)
        ? { ...item, status: "cancelled", completed: true, completedAt, error: "" }
        : item);
      storeHistory(next);
      return next;
    });
    setGenerationProgress((current) => current && promptIds.includes(current.promptId) ? null : current);
    setUpscaleProgress((current) => current && promptIds.includes(current.promptId) ? null : current);
  }

  async function reorderPendingQueue(promptIds: string[], successMessage: string) {
    if (queueBusy) return;
    setError("");
    setQueueBusy("reorder");
    try {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reorder-pending", promptIds }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "调整队列顺序失败");
      setMessage(successMessage);
    } catch (reorderError) {
      setError(reorderError instanceof Error ? reorderError.message : "调整队列顺序失败");
    } finally {
      await refresh();
      setQueueBusy("");
      setQueueDraggedPromptId("");
      setQueueDragOverPromptId("");
      setQueueDragPointer(null);
      setQueuePreviewPromptIds([]);
      queuePreviewPromptIdsRef.current = [];
      queueDropCommittedRef.current = false;
    }
  }

  function movePendingTask(promptId: string, targetIndex: number, successMessage: string) {
    const promptIds = (status?.pendingJobs || []).map((job) => job.promptId);
    const sourceIndex = promptIds.indexOf(promptId);
    const boundedTargetIndex = Math.max(0, Math.min(promptIds.length - 1, targetIndex));
    if (sourceIndex < 0 || sourceIndex === boundedTargetIndex) return;
    promptIds.splice(sourceIndex, 1);
    promptIds.splice(boundedTargetIndex, 0, promptId);
    void reorderPendingQueue(promptIds, successMessage);
  }

  function updateQueueDragPointer(event: DragEvent<HTMLDivElement>) {
    if (event.clientX > 0 || event.clientY > 0) setQueueDragPointer({ x: event.clientX, y: event.clientY });
  }

  function previewPendingTask(event: DragEvent<HTMLDivElement>, targetPromptId: string) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    updateQueueDragPointer(event);
    const sourcePromptId = queueDraggedPromptId || event.dataTransfer.getData("text/plain");
    if (!sourcePromptId || sourcePromptId === targetPromptId) return;
    const currentPromptIds = queuePreviewPromptIdsRef.current.length
      ? queuePreviewPromptIdsRef.current
      : actualPendingPromptIds;
    if (!currentPromptIds.includes(sourcePromptId) || !currentPromptIds.includes(targetPromptId)) return;
    const targetRect = event.currentTarget.getBoundingClientRect();
    const insertAfterTarget = event.clientY >= targetRect.top + targetRect.height / 2;
    const nextPromptIds = previewQueueOrder(currentPromptIds, sourcePromptId, targetPromptId, insertAfterTarget);
    if (nextPromptIds.every((promptId, index) => promptId === currentPromptIds[index])) return;
    queueFlipRectsRef.current = new Map(currentPromptIds.flatMap((promptId) => {
      const element = queueItemRefs.current[promptId];
      return element ? [[promptId, element.getBoundingClientRect()] as const] : [];
    }));
    queuePreviewPromptIdsRef.current = nextPromptIds;
    setQueuePreviewPromptIds(nextPromptIds);
    setQueueDragOverPromptId(targetPromptId);
  }

  function dropPendingTask(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const sourcePromptId = queueDraggedPromptId || event.dataTransfer.getData("text/plain");
    const promptIds = queuePreviewPromptIdsRef.current;
    queueDropCommittedRef.current = true;
    setQueueDragPointer(null);
    setQueueDragOverPromptId("");
    setQueueDraggedPromptId("");
    if (!sourcePromptId || promptIds.length !== actualPendingPromptIds.length
      || promptIds.every((promptId, index) => promptId === actualPendingPromptIds[index])) {
      setQueuePreviewPromptIds([]);
      queuePreviewPromptIdsRef.current = [];
      queueDropCommittedRef.current = false;
      return;
    }
    setQueueDropSettlingPromptId(sourcePromptId);
    window.setTimeout(() => setQueueDropSettlingPromptId((current) => current === sourcePromptId ? "" : current), 360);
    void reorderPendingQueue([...promptIds], "等待任务顺序已更新");
  }

  async function queueAction(action: "interrupt" | "clear" | "cancel-pending", promptId = "") {
    const targetPromptId = action === "interrupt"
      ? promptId || status?.runningPromptId || generationProgress?.promptId || ""
      : promptId;
    const targetJob = [...(status?.runningJobs || []), ...(status?.pendingJobs || [])]
      .find((job) => job.promptId === targetPromptId);
    const confirmation = action === "interrupt"
      ? `确认取消当前正在${targetJob?.kind === "upscale" ? "超分" : "生成"}的任务？已完成的计算不会保留，任务不会自动重试。`
      : action === "clear"
        ? "确认取消全部等待中的任务？当前正在生成的任务不会受影响。"
        : "确认取消这条排队任务？任务不会自动重试。";
    if (!window.confirm(confirmation)) return;
    setError("");
    setQueueBusy(targetPromptId || action);
    if (action === "interrupt") setMessage("正在取消，等待后端确认任务退出…");
    try {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, promptId: targetPromptId }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "操作失败");
      const affectedIds = Array.isArray(result.promptIds)
        ? result.promptIds.filter((value: unknown): value is string => typeof value === "string" && Boolean(value))
        : typeof result.promptId === "string" && result.promptId
          ? [result.promptId]
          : [targetPromptId].filter(Boolean);
      markTasksCancelled(affectedIds);
      setMessage(action === "interrupt" ? "当前任务已取消" : action === "clear" ? "全部等待任务已取消" : "排队任务已取消");
      await refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "操作失败");
    } finally {
      setQueueBusy("");
    }
  }

  async function freeBackendMemory() {
    if ((status?.running || 0) > 0 || (status?.pending || 0) > 0) {
      setError("队列中仍有任务，不能释放模型内存");
      return;
    }
    if (!window.confirm(
      "确认释放内存和显存中的模型缓存？后端不会关闭，下一次仍可正常生成，但需要重新加载模型，首次生成会更慢。",
    )) return;
    setError("");
    setBackendAction("free");
    try {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "free-memory" }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "释放内存失败");
      setMessage("已请求释放模型内存和显存；下一次可以正常生成，但首次加载会更慢");
      window.setTimeout(refresh, 900);
    } catch (freeError) {
      setError(freeError instanceof Error ? freeError.message : "释放内存失败");
    } finally {
      setBackendAction("");
    }
  }

  async function deleteHistoryItem(item: HistoryItem) {
    if (item.status === "running" || item.status === "queued") {
      setError("请先取消该任务，再删除历史记录");
      return;
    }
    const includesVideo = Boolean(item.filename && item.status === "success");
    const confirmation = includesVideo
      ? "确认删除这条历史记录，并把生成的视频原文件移入 Windows 回收站？参考图和模型不会删除。"
      : "确认删除这条历史记录？参考图和模型不会删除。";
    if (!window.confirm(confirmation)) return;
    setHistoryBusy(item.promptId);
    setError("");
    try {
      if (includesVideo) {
        if (!window.h3Desktop) throw new Error("删除视频原文件需要使用 PRISM H3 桌面版");
        await window.h3Desktop.trashOutput({
          filename: item.filename,
          subfolder: item.subfolder,
          type: item.type,
        });
      }
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete-history", promptId: item.promptId }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "删除历史记录失败");
      setHistory((current) => {
        const next = current.filter((entry) => entry.promptId !== item.promptId);
        storeHistory(next);
        return next;
      });
      setSelected((current) => current.filter((id) => id !== item.promptId));
      setPromptDetail((current) => current?.promptId === item.promptId ? null : current);
      setMessage(includesVideo ? "历史记录已删除，视频原文件已移入回收站" : "历史记录已删除");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "删除失败");
    } finally {
      setHistoryBusy("");
    }
  }

  async function deleteLongVideoProject(project: LongVideoProject) {
    const chainId = project.chainId || project.id;
    if (project.status === "running" || project.status === "assembling") {
      setError("请先停止当前长视频任务，再删除项目");
      return;
    }
    const mediaByPath = new Map<string, LongVideoMedia>();
    const versionMedia = project.segments.flatMap((segment) => (segment.versions || []).map((version) => version.media));
    for (const media of [project.finalMedia, ...project.segments.map((segment) => segment.media), ...versionMedia]) {
      if (!media) continue;
      const key = `${media.outputDirectory || ""}/${media.subfolder}/${media.filename}`.toLowerCase();
      mediaByPath.set(key, media);
    }
    const mediaItems = [...mediaByPath.values()];
    const confirmation = mediaItems.length
      ? `确认删除这个无缝长视频项目，并把最终成片及分段视频（共 ${mediaItems.length} 个文件）移入 Windows 回收站？项目记录也会删除，其他任务不受影响。`
      : "确认删除这个无缝长视频项目记录？其他任务不受影响。";
    if (!window.confirm(confirmation)) return;
    if (!window.h3Desktop) {
      setError("删除无缝长视频项目需要使用 PRISM H3 桌面版");
      return;
    }

    const busyKey = `long:${chainId}`;
    let movedCount = 0;
    setHistoryBusy(busyKey);
    setError("");
    try {
      for (const media of mediaItems) {
        const result = await window.h3Desktop.trashOutput(media);
        if (!result.missing) movedCount += 1;
      }
      await window.h3Desktop.deleteLongVideoProject(chainId);
      const segmentPromptIds = new Set(project.segments.flatMap((segment) => [segment.promptId, ...(segment.versions || []).map((version) => version.promptId)]).filter((id): id is string => Boolean(id)));
      setHistory((current) => {
        const next = current.filter((entry) => entry.chainId !== chainId && !segmentPromptIds.has(entry.promptId));
        storeHistory(next);
        return next;
      });
      setLongVideoProjects((current) => current.filter((item) => (item.chainId || item.id) !== chainId));
      setDeletedLongVideoChainIds((current) => current.includes(chainId) ? current : [chainId, ...current]);
      setSelected((current) => current.filter((id) => !segmentPromptIds.has(id)));
      setPromptDetail((current) => current && segmentPromptIds.has(current.promptId) ? null : current);
      setOpenHistoryInfo((current) => current && segmentPromptIds.has(current) ? null : current);
      setMessage(movedCount ? `长视频项目已删除，${movedCount} 个视频已移入 Windows 回收站` : "长视频项目记录已删除");
    } catch (deleteError) {
      const reason = deleteError instanceof Error ? deleteError.message : "删除失败";
      setError(movedCount ? `${reason}；已有 ${movedCount} 个视频移入回收站，项目记录仍保留` : reason);
    } finally {
      setHistoryBusy("");
    }
  }

  async function copyPromptText(item: HistoryItem) {
    try {
      await navigator.clipboard.writeText(item.prompt || item.error || "");
      setMessage("完整提示词已复制");
    } catch {
      setError("复制失败，请手动选择提示词文本");
    }
  }

  function toggleCompare(id: string) {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= 4) return current;
      return [...current, id];
    });
  }

  async function playAll() {
    await Promise.allSettled(
      selectedItems.map((item) => videoRefs.current[item.promptId]?.play()),
    );
  }

  function pauseAll() {
    selectedItems.forEach((item) => videoRefs.current[item.promptId]?.pause());
  }

  function seekAll(value: number) {
    setCompareTime(value);
    selectedItems.forEach((item) => {
      const video = videoRefs.current[item.promptId];
      if (video) video.currentTime = Math.min(value, video.duration || value);
    });
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true" />
          <div className="brand-copy">
            <div className="brand-wordmark"><h1>PRISM H3</h1><span>控制台</span></div>
            <p>本地 AI 视频工作台 <em>MiniMax H3 引擎</em></p>
          </div>
        </div>
        <div className="system-strip" aria-live="polite">
          <span className={`online-dot ${status?.online ? "is-online" : ""}`} />
          <div>
            <strong>{status?.online ? "ComfyUI 在线" : "ComfyUI 离线"}</strong>
            <small>{status?.online ? `v${status.comfyVersion}` : status?.error || "连接中"}</small>
          </div>
          <div className="strip-metric">
            <small>运行 / 等待</small>
            <strong>{status?.running ?? 0} / {status?.pending ?? 0}</strong>
          </div>
          <div className="strip-metric wide">
            <small>可用显存</small>
            <strong>{formatBytes(status?.vramFree || 0)}</strong>
          </div>
          {desktopInfo && (
            <>
              <button
                className={`backend-power-button ${status?.online ? "is-stop" : ""}`}
                disabled={Boolean(backendAction)}
                title={status?.online && ((status.running || 0) > 0 || (status.pending || 0) > 0) ? "任务运行期间不会关闭后台" : undefined}
                onClick={() => status?.online
                  ? stopCurrentBackend()
                  : selectedBackendProfile
                    ? startAndConnectBackend(selectedBackendProfile.id)
                    : setSettingsOpen(true)}
              >
                {backendAction === "start" ? "启动中…" : backendAction === "stop" ? "关闭中…" : status?.online ? "安全关闭" : selectedBackendProfile ? "启动后端" : "配置后端"}
              </button>
              {status?.online && (
                <button
                  className="settings-button"
                  disabled={Boolean(backendAction) || Boolean((status.running || 0) > 0 || (status.pending || 0) > 0)}
                  title={(status.running || 0) > 0 || (status.pending || 0) > 0 ? "任务全部结束后才能释放内存" : "卸载缓存模型，但保持后端在线"}
                  onClick={freeBackendMemory}
                >
                  {backendAction === "free" ? "释放中…" : "释放内存"}
                </button>
              )}
              <button className="settings-button" onClick={() => setSettingsOpen(true)}>
                连接设置
              </button>
              <button className="settings-button" onClick={() => window.h3Desktop?.openManual()}>
                操作手册
              </button>
            </>
          )}
        </div>
      </header>

      {settingsOpen && desktopInfo && (
        <div className="settings-backdrop">
          <section className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="settings-heading">
              <div><span className="eyebrow">PRISM H3 · v{desktopInfo.version}</span><h2 id="settings-title">设置</h2></div>
              <button aria-label="关闭设置" onClick={() => setSettingsOpen(false)}>×</button>
            </div>
            <div className="backend-launcher-card theme-settings-card">
              <div className="backend-launcher-heading"><strong>界面主题</strong><span>{theme === "dark" ? "深色" : "浅色"}</span></div>
              <div className="settings-actions">
                <button className={theme === "dark" ? "accent" : ""} onClick={() => applyTheme("dark")}>深色主题</button>
                <button className={theme === "light" ? "accent" : ""} onClick={() => applyTheme("light")}>浅色主题</button>
              </div>
              <small>选择会保存在本机，下次打开继续使用当前主题。</small>
            </div>
            <div className="backend-launcher-card sound-settings-card">
              <div className="backend-launcher-heading"><strong>生成完成提示音</strong><span>{completionSoundEnabled ? "已开启" : "已关闭"}</span></div>
              <div className="settings-actions">
                <button className={completionSoundEnabled ? "accent" : ""} onClick={() => updateCompletionSoundEnabled(true)}>开启</button>
                <button className={!completionSoundEnabled ? "accent" : ""} onClick={() => updateCompletionSoundEnabled(false)}>关闭</button>
              </div>
              <div className="sound-option-list">
                {COMPLETION_SOUND_OPTIONS.map((option) => (
                  <button className={`sound-option ${completionSoundStyle === option.id ? "selected" : ""}`} type="button" key={option.id} onClick={() => updateCompletionSoundStyle(option.id)}>
                    <strong>{option.name}</strong><em>试听</em>
                  </button>
                ))}
              </div>
              <small>只在新的视频生成或独立超分成功完成时播放；打开客户端不会补响历史任务。</small>
            </div>
            <div className="backend-launcher-card storage-settings-card">
              <div className="backend-launcher-heading"><strong>保存与历史</strong><span>{desktopInfo.output.custom ? "自定义目录" : "默认目录"}</span></div>
              <div className="storage-path-row">
                <code title={desktopInfo.output.outputDirectory}>{desktopInfo.output.outputDirectory || "尚未找到配套输出目录"}</code>
                <span className={desktopInfo.output.available ? "available" : "unavailable"}>{desktopInfo.output.available ? formatStorage(desktopInfo.output.freeBytes) : "目录不可用"}</span>
              </div>
              <small>新视频由 ComfyUI 直接写入这里；切换目录时会先确认队列为空，再安全重启配套后端。</small>
              <div className="settings-actions">
                <button className="accent" onClick={chooseOutputDirectory} disabled={Boolean(backendAction) || !desktopInfo.output.managed}>{backendAction === "output" ? "正在切换…" : "更改输出目录"}</button>
                <button onClick={() => window.h3Desktop?.openOutputDirectory()} disabled={!desktopInfo.output.available}>打开目录</button>
                <button onClick={resetOutputDirectory} disabled={Boolean(backendAction) || !desktopInfo.output.custom || !desktopInfo.output.managed}>恢复默认</button>
                <button onClick={scanOutputVideos} disabled={Boolean(backendAction) || !desktopInfo.output.available}>{backendAction === "scan" ? "正在扫描…" : "扫描旧视频"}</button>
              </div>
              <small title={desktopInfo.historyPath}>历史记录固定保存在：{desktopInfo.historyPath}</small>
              {!desktopInfo.output.managed && <div className="settings-error">当前连接不是受控的 PRISM H3 配套后端，只能查看目录，不能自动修改其全局输出路径。</div>}
            </div>
            <label className="settings-field">
              <span>ComfyUI 地址</span>
              <input value={backendUrl} onChange={(event) => setBackendUrl(event.target.value)} placeholder="http://127.0.0.1:8188" />
              <small>修改后客户端会自动重启；支持本机或局域网内的 HTTP/HTTPS 地址。</small>
            </label>
            {settingsError && <div className="settings-error">{settingsError}</div>}
            <div className="settings-actions primary">
              <button onClick={saveBackendUrl}>保存并重启</button>
              <button onClick={detectLocalBackends} disabled={Boolean(backendAction)}>{backendAction === "detect" ? "正在检测…" : "检测本机 ComfyUI"}</button>
              <button onClick={() => window.h3Desktop?.openComfyUi()}>浏览器中打开</button>
              <button onClick={() => window.h3Desktop?.openLogs()}>打开日志</button>
              <button onClick={() => window.h3Desktop?.openManual()}>打开操作手册</button>
              <button onClick={() => window.h3Desktop?.openTutorial()}>打开图文教程</button>
            </div>
            <div className="backend-launcher-card">
              <div className="backend-launcher-heading"><strong>后端启动配置</strong><span>{backendProfiles.length > 0 ? `${backendProfiles.length} 套` : "未发现配套后端"}</span></div>
              {backendProfiles.length === 0 && <code>安装在配套目录的 H3 后端会自动出现，也可以手动添加其他后端。</code>}
              <div className="backend-profile-list">
                {backendProfiles.map((profile) => (
                  <div className={`backend-profile ${profile.id === selectedBackendId ? "selected" : ""}`} key={profile.id}>
                    <button className="backend-profile-main" onClick={() => selectBackendProfile(profile.id)}>
                      <strong>{profile.name}</strong><span>{profile.url}</span><small title={profile.launcher}>{profile.launcher}</small>
                    </button>
                    <div className="backend-profile-actions">
                      <button
                        className={status?.online && profile.id === selectedBackendId ? "stop" : "accent"}
                        onClick={() => status?.online && profile.id === selectedBackendId ? stopCurrentBackend() : startAndConnectBackend(profile.id)}
                        disabled={Boolean(backendAction) || Boolean(status?.online && profile.id !== selectedBackendId)}
                      >
                        {backendAction === "start" && profile.id === selectedBackendId ? "启动中…" : backendAction === "stop" && profile.id === selectedBackendId ? "关闭中…" : status?.online && profile.id === selectedBackendId ? "安全关闭" : status?.online ? "已有后端在线" : "启动并连接"}
                      </button>
                      <button onClick={() => removeBackendProfile(profile.id)}>删除</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="settings-actions">
                <button onClick={chooseBackendLauncher}>＋ 添加后端启动程序</button>
              </div>
              <label className="backend-autostart"><input type="checkbox" checked={autoStartBackend} disabled={!selectedBackendProfile} onChange={(event) => updateAutoStartBackend(event.target.checked)} /><span>打开前端时自动启动当前选中的后端{selectedBackendProfile ? `：${selectedBackendProfile.name}` : ""}</span></label>
            </div>
            {detectedBackends.length > 0 && (
              <div className="detected-backends">
                <div className="backend-launcher-heading"><strong>检测到的运行中后端</strong><span>{detectedBackends.length} 个</span></div>
                {detectedBackends.map((backend) => (
                  <div className="detected-backend" key={backend.url}>
                    <div><strong>{backend.url}</strong><small>{backend.device} · ComfyUI {backend.version}</small><span>{backend.h3Ready ? "H3可用" : "非H3"}{backend.turbo ? " · Turbo" : ""}{backend.spectrum ? " · Spectrum" : ""}{backend.rtx ? " · RTX超分" : ""}</span></div>
                    <button onClick={() => connectDetectedBackend(backend.url)} disabled={backend.url === desktopInfo.comfyUrl}>{backend.url === desktopInfo.comfyUrl ? "当前连接" : "连接"}</button>
                  </div>
                ))}
              </div>
            )}
            <div className="capability-summary">
              <div><span>H3 基础生成</span><strong className={capabilities?.baseReady ? "ready" : "missing"}>{!status?.online ? "未检测" : capabilities?.baseReady ? "已就绪" : "未就绪"}</strong></div>
              <div><span>模型格式</span><strong className={capabilities?.baseReady ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.ggufMode ? "GGUF 轻量" : "原生量化"}</strong></div>
              <div><span>全能参考</span><strong className={capabilities?.referenceReady ? "ready" : "missing"}>{!status?.online ? "未检测" : capabilities?.referenceReady ? "已就绪" : "未就绪"}</strong></div>
              <div><span>SageAttention</span><strong className={capabilities?.sageAvailable ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.sageAvailable ? "可用" : "未安装"}</strong></div>
              <div><span>Spectrum</span><strong className={capabilities?.spectrumAvailable ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.spectrumAvailable ? "可用" : "未安装"}</strong></div>
              <div><span>Turbo v4</span><strong className={capabilities?.turboReady ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.turboReady ? "可用" : "未安装"}</strong></div>
              <div><span>LightX2V 544p v1.0</span><strong className={capabilities?.lightx2v544Ready ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.lightx2v544Ready ? "可用" : "未安装"}</strong></div>
              <div><span>LightX2V 768p v1.0</span><strong className={capabilities?.lightx2v768Ready ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.lightx2v768Ready ? "可用" : "未安装"}</strong></div>
              <div><span>视频超分</span><strong className={capabilities?.videoSuperResolutionAvailable ? "ready" : "optional"}>{!status?.online ? "未检测" : capabilities?.videoSuperResolutionBackend === "model" ? `AI 模型 · ${capabilities.selected.upscaleModel2x || capabilities.selected.upscaleModel}` : capabilities?.videoSuperResolutionBackend === "rtx" ? "RTX · 可用" : capabilities?.rtxSuperResolutionUnavailableReason || "未安装"}</strong></div>
            </div>
            {capabilities?.missing?.length ? <p className="missing-note">当前后端缺少：{capabilities.missing.join("、")}</p> : null}
            <div className="detected-models">
              <span>自动选择的基础模型</span><code>{capabilities?.selected.baseModel || "—"}</code>
              <span>自动选择的参考模型</span><code>{capabilities?.selected.referenceModel || "—"}</code>
              <span>自动选择的文本编码器</span><code>{capabilities?.selected.textEncoder || "—"}</code>
            </div>
            <footer>客户端 v{desktopInfo.version} · 后端能力每 20 秒自动重新检测</footer>
          </section>
        </div>
      )}

      <nav className="main-tabs" aria-label="主功能">
        <button className={view === "generate" ? "active" : ""} onClick={() => setView("generate")}><span className="tab-index">01</span>生成工作台</button>
        <button className={view === "long" ? "active" : ""} onClick={() => setView("long")}><span className="tab-index">02</span>无缝长视频</button>
        <button className={view === "upscale" ? "active" : ""} onClick={() => setView("upscale")}><span className="tab-index">03</span>视频超分</button>
        <button className={view === "face-refine" ? "active" : ""} onClick={() => setView("face-refine")}><span className="tab-index">04</span>人脸精修</button>
        <button className={view === "history" ? "active" : ""} onClick={() => setView("history")}>
          <span className="tab-index">05</span>生成历史
          {selected.length > 0 && <span className="tab-count">{selected.length}</span>}
        </button>
      </nav>

      {view === "generate" ? (
        <div className="workspace-grid">
          <div className="primary-column">
          <section className="main-panel">
            <div className="section-heading">
              <div><span className="eyebrow">创作入口</span><h2>选择生成模式</h2></div>
              <span className="fixed-badge">24 FPS 原生固定</span>
            </div>

            <div className="mode-grid">
              {MODES.map((item) => (
                <button key={item.id} className={`mode-card ${mode === item.id ? "active" : ""}`} onClick={() => { setMode(item.id); if (item.id === "reference" && accelerationModel.startsWith("lightx2v-")) setAccelerationModel("none"); }}>
                  <strong>{item.label}</strong>
                  <span>{item.hint}</span>
                  {item.id === "first" && firstFrame && <small>已选首帧</small>}
                  {item.id === "first-last" && (firstLastFirstFrame || lastFrame) && <small>已选 {[firstLastFirstFrame, lastFrame].filter(Boolean).length}/2</small>}
                  {item.id === "reference" && referenceTotal > 0 && <small>图片 {referenceFiles.length} · 视频 {referenceVideos.length} · 音频 {referenceAudios.length}</small>}
                  {item.id === "reference" && !capabilities?.referenceReady && <em>后端未就绪</em>}
                </button>
              ))}
            </div>

            {(mode === "first" || mode === "first-last") && (
              <div className={`upload-grid ${mode === "first" ? "single" : ""}`}>
                <div className={`upload-box ${activeFirstFrame ? "has-file" : ""} ${dragTarget === "first" ? "drop-active" : ""}`} role="button" aria-label="首帧图片选择、粘贴和拖放区" tabIndex={0} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) firstFrameInputRef.current?.click(); }} onPaste={(event) => handleImagePaste(event, "first")} onDragEnter={(event) => handleImageDrag(event, "first")} onDragOver={(event) => handleImageDrag(event, "first")} onDragLeave={() => setDragTarget(null)} onDrop={(event) => handleImageDrop(event, "first")}>
                  <input ref={firstFrameInputRef} id="first-frame-input" aria-label="选择首帧" type="file" accept={IMAGE_ACCEPT} onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => selectFirstFrame(event.target.files?.[0])} />
                  {activeFirstFrame ? <>
                    <button className="asset-preview-button" type="button" onClick={() => setPreviewAsset(activeFirstFrame)} aria-label="放大查看首帧">
                      <span className="asset-canvas" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img className="first-frame-preview" style={{ objectFit: frameFit === "cover" ? "cover" : "fill" }} src={activeFirstFrame.previewUrl} alt="首帧实际参考区域" />
                      </span>
                    </button>
                    <div className="asset-copy">
                      <span className="upload-symbol">01</span><strong>首帧实际参考</strong>
                      <small title={activeFirstFrame.file.name}>{activeFirstFrame.file.name}</small>
                      <span>{activeFirstFrame.width}×{activeFirstFrame.height} · {ratioLabel(activeFirstFrame.width, activeFirstFrame.height)} · {formatFileSize(activeFirstFrame.file.size)}</span>
                    </div>
                  </> : <><span className="upload-symbol">01</span><strong>上传首帧</strong><small>点击选择、Ctrl+V粘贴或拖入 · 最大50MB</small></>}
                  {activeFirstFrame && <div className="upload-actions"><label htmlFor="first-frame-input">更换</label><button type="button" onClick={clearFirstFrame}>删除</button></div>}
                </div>
                {mode === "first-last" && (
                  <div className={`upload-box ${lastFrame ? "has-file" : ""} ${dragTarget === "last" ? "drop-active" : ""}`} role="button" aria-label="尾帧图片选择、粘贴和拖放区" tabIndex={0} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) lastFrameInputRef.current?.click(); }} onPaste={(event) => handleImagePaste(event, "last")} onDragEnter={(event) => handleImageDrag(event, "last")} onDragOver={(event) => handleImageDrag(event, "last")} onDragLeave={() => setDragTarget(null)} onDrop={(event) => handleImageDrop(event, "last")}>
                    <input ref={lastFrameInputRef} id="last-frame-input" aria-label="选择尾帧" type="file" accept={IMAGE_ACCEPT} onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => selectLastFrame(event.target.files?.[0])} />
                    {lastFrame ? <>
                      <button className="asset-preview-button" type="button" onClick={() => setPreviewAsset(lastFrame)} aria-label="放大查看尾帧">
                        <span className="asset-canvas" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img className="last-frame-preview" style={{ objectFit: frameFit === "cover" ? "cover" : "fill" }} src={lastFrame.previewUrl} alt="尾帧实际参考区域" />
                        </span>
                      </button>
                      <div className="asset-copy">
                        <span className="upload-symbol">02</span><strong>尾帧实际参考</strong>
                        <small title={lastFrame.file.name}>{lastFrame.file.name}</small>
                        <span>{lastFrame.width}×{lastFrame.height} · {ratioLabel(lastFrame.width, lastFrame.height)} · {formatFileSize(lastFrame.file.size)}</span>
                      </div>
                    </> : <><span className="upload-symbol">02</span><strong>上传尾帧</strong><small>点击选择、Ctrl+V粘贴或拖入 · 最大50MB</small></>}
                    {lastFrame && <div className="upload-actions"><label htmlFor="last-frame-input">更换</label><button type="button" onClick={clearLastFrame}>删除</button></div>}
                  </div>
                )}
              </div>
            )}
            {(mode === "first" || mode === "first-last") && (activeFirstFrame || lastFrame) && (
              <div className="frame-fit-notice">
                <strong>{frameFit === "cover" ? "首尾帧将居中裁切到目标画幅" : "首尾帧将拉伸填满目标画幅"}</strong>
                <span>目标 {aspectRatio} · {size.width}×{size.height}；点击缩略图可检查实际参考区域。</span>
                {mode === "first-last" && activeFirstFrame && lastFrame && ratioLabel(activeFirstFrame.width, activeFirstFrame.height) !== ratioLabel(lastFrame.width, lastFrame.height) && (
                  <em>首帧与尾帧原始比例不同，建议先统一比例；仍可按当前适配方式提交。</em>
                )}
              </div>
            )}

            {mode === "reference" && (
              <div className={`reference-zone ${dragTarget === "reference" ? "drop-active" : ""}`} role="button" aria-label="参考图片、视频和音频选择、粘贴和拖放区" tabIndex={0} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) referenceInputRef.current?.click(); }} onPaste={(event) => handleImagePaste(event, "reference")} onDragEnter={handleReferenceDrag} onDragOver={handleReferenceDrag} onDragLeave={() => setDragTarget(null)} onDrop={handleReferenceDrop}>
                <div className="reference-notice">
                  <strong>{capabilities?.referenceReady ? "全能参考模式已就绪" : "参考能力尚未就绪"}</strong>
                  <p>{capabilities?.referenceReady ? "图片、视频、音频分别按顺序对应 <Picture n>、<Video n>、<Audio n>。参考视频会统一按 24fps 取样，原声可单独开关。" : "客户端未检测到完整 Ref2VA 模型或媒体参考节点，请检查后端安装包。"}</p>
                </div>
                <div className="reference-toolbar">
                  <span>图片 {referenceFiles.length}/9 · 视频 {referenceVideos.length}/3 · 独立音频 {referenceAudios.length}/3</span>
                  {referenceTotal > 0 && <button type="button" onClick={clearAllReferences}>清空全部</button>}
                </div>
                <div className="reference-section-title"><strong>参考图片</strong><span>Picture 1～{Math.max(1, referenceFiles.length)}</span></div>
                <div className="reference-gallery">
                  {referenceFiles.map((asset, index) => (
                    <article className="reference-card" key={asset.id}>
                      <button className="reference-preview" type="button" onClick={() => setPreviewAsset(asset)} aria-label={`放大查看参考图 ${index + 1}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={asset.previewUrl} alt={`参考图 ${index + 1}`} />
                        <span>Picture {index + 1}</span>
                      </button>
                      <div className="reference-meta">
                        <strong title={asset.file.name}>{asset.file.name}</strong>
                        <span>{asset.width}×{asset.height} · {ratioLabel(asset.width, asset.height)}</span>
                      </div>
                      <div className="reference-actions">
                        <button type="button" onClick={() => moveReference(index, -1)} disabled={index === 0} aria-label={`参考图 ${index + 1} 前移`}>←</button>
                        <button type="button" className="insert-tag" onClick={() => insertPictureTag(index)}>插入标签</button>
                        <button type="button" onClick={() => moveReference(index, 1)} disabled={index === referenceFiles.length - 1} aria-label={`参考图 ${index + 1} 后移`}>→</button>
                        <button type="button" className="remove-reference" onClick={() => removeReference(index)}>删除</button>
                      </div>
                    </article>
                  ))}
                  {referenceFiles.length < 9 && (
                    <label className="reference-add" htmlFor="reference-images-input">
                      <input ref={referenceInputRef} id="reference-images-input" aria-label="添加参考图片" type="file" accept={IMAGE_ACCEPT} multiple onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => selectReferenceFiles(Array.from(event.target.files || []))} />
                      <strong>＋ 添加参考图</strong><span>点击、粘贴或拖入 PNG / JPG / WEBP</span>
                    </label>
                  )}
                </div>
                <div className="reference-section-title"><strong>参考视频</strong><span>2～15 秒 · 自动归一为 24fps</span></div>
                <div className="reference-gallery reference-media-gallery">
                  {referenceVideos.map((asset, index) => {
                    const audioIndex = referenceVideos.slice(0, index).filter((item) => item.useAudio).length;
                    return (
                      <article className="reference-card reference-video-card" key={asset.id}>
                        <div className="reference-preview reference-video-preview">
                          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                          <video src={asset.previewUrl} controls preload="metadata" />
                          <span>Video {index + 1}</span>
                        </div>
                        <div className="reference-meta">
                          <strong title={asset.file.name}>{asset.file.name}</strong>
                          <span>{asset.width}×{asset.height} · {asset.duration.toFixed(2)}秒 · 24fps/{asset.normalizedFrames}帧</span>
                        </div>
                        <label className="reference-audio-toggle">
                          <input type="checkbox" checked={asset.useAudio} onChange={() => toggleReferenceVideoAudio(index)} />
                          <span>{asset.useAudio ? `尝试使用原声 · Audio ${audioIndex + 1}` : "不使用原声"}</span>
                        </label>
                        <div className="reference-actions reference-media-actions">
                          <button type="button" onClick={() => moveReferenceVideo(index, -1)} disabled={index === 0} aria-label={`参考视频 ${index + 1} 前移`}>←</button>
                          <button type="button" className="insert-tag" onClick={() => insertReferenceTag("Video", index)}>插入 Video</button>
                          <button type="button" onClick={() => moveReferenceVideo(index, 1)} disabled={index === referenceVideos.length - 1} aria-label={`参考视频 ${index + 1} 后移`}>→</button>
                          <button type="button" className="remove-reference" onClick={() => removeReferenceVideo(index)}>删除</button>
                        </div>
                        {asset.useAudio && <button className="reference-secondary-tag" type="button" onClick={() => insertReferenceTag("Audio", audioIndex)}>插入 &lt;Audio {audioIndex + 1}&gt;</button>}
                      </article>
                    );
                  })}
                  {referenceVideos.length < 3 && (
                    <label className="reference-add" htmlFor="reference-videos-input">
                      <input ref={referenceVideoInputRef} id="reference-videos-input" aria-label="添加参考视频" type="file" accept={VIDEO_ACCEPT} multiple onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => selectReferenceVideos(Array.from(event.target.files || []))} />
                      <strong>＋ 添加参考视频</strong><span>MP4 / MOV / WEBM / MKV · 最大250MB</span>
                    </label>
                  )}
                </div>
                <div className="reference-section-title"><strong>独立参考音频</strong><span>0.2～15 秒</span></div>
                <div className="reference-gallery reference-media-gallery">
                  {referenceAudios.map((asset, index) => {
                    const audioIndex = referenceVideoAudioCount + index;
                    return (
                      <article className="reference-card reference-audio-card" key={asset.id}>
                        <div className="reference-audio-preview"><strong>Audio {audioIndex + 1}</strong><span>{asset.duration.toFixed(2)} 秒</span></div>
                        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                        <audio src={asset.previewUrl} controls preload="metadata" />
                        <div className="reference-meta"><strong title={asset.file.name}>{asset.file.name}</strong><span>{formatFileSize(asset.file.size)}</span></div>
                        <div className="reference-actions reference-media-actions">
                          <button type="button" onClick={() => moveReferenceAudio(index, -1)} disabled={index === 0} aria-label={`参考音频 ${index + 1} 前移`}>←</button>
                          <button type="button" className="insert-tag" onClick={() => insertReferenceTag("Audio", audioIndex)}>插入 Audio</button>
                          <button type="button" onClick={() => moveReferenceAudio(index, 1)} disabled={index === referenceAudios.length - 1} aria-label={`参考音频 ${index + 1} 后移`}>→</button>
                          <button type="button" className="remove-reference" onClick={() => removeReferenceAudio(index)}>删除</button>
                        </div>
                      </article>
                    );
                  })}
                  {referenceAudios.length < 3 && (
                    <label className="reference-add" htmlFor="reference-audios-input">
                      <input ref={referenceAudioInputRef} id="reference-audios-input" aria-label="添加参考音频" type="file" accept={AUDIO_ACCEPT} multiple onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => selectReferenceAudios(Array.from(event.target.files || []))} />
                      <strong>＋ 添加参考音频</strong><span>WAV / MP3 / M4A / FLAC / OGG · 最大100MB</span>
                    </label>
                  )}
                </div>
              </div>
            )}

            <div className={`prompt-block ${dragTarget === "prompt" ? "drop-active" : ""}`} onPaste={(event) => handleImagePaste(event, "prompt")} onDragEnter={(event) => handleImageDrag(event, "prompt")} onDragOver={(event) => handleImageDrag(event, "prompt")} onDragLeave={() => setDragTarget(null)} onDrop={(event) => handleImageDrop(event, "prompt")}>
              <div className="field-topline"><label htmlFor="prompt">视频提示词</label><span>{mode === "reference" ? "输入 @ 选择图片、视频或音频 · " : "可粘贴/拖入图片 · "}{prompt.length} 字</span></div>
              <div className="prompt-editor-shell">
                <textarea
                  ref={promptRef}
                  id="prompt"
                  value={prompt}
                  onChange={(event) => {
                    setPrompt(event.target.value);
                    updatePictureMention(event.target.value, event.target.selectionStart);
                  }}
                  onKeyDown={handlePromptKeyDown}
                  onClick={(event) => updatePictureMention(event.currentTarget.value, event.currentTarget.selectionStart)}
                  onBlur={() => window.setTimeout(() => setPictureMention(null), 120)}
                  placeholder={mode === "reference" ? "输入完整的 H3 视频提示词；输入 @ 可选择图片、视频或音频……" : "输入完整的 H3 视频提示词……"}
                  rows={13}
                />
                {mode === "reference" && pictureMention && (
                  <div className="picture-mention-menu" role="listbox" aria-label="选择提示词中的参考素材">
                    <div className="picture-mention-heading"><strong>选择参考素材</strong><span>可输入 @图片 / @视频 / @音频 筛选</span></div>
                    {referenceMentionOptions.length ? referenceMentionOptions.map(({ asset, index, kind, label }, optionIndex) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={optionIndex === pictureMentionSelection}
                        className={optionIndex === pictureMentionSelection ? "active" : ""}
                        key={`${kind}:${asset.id}:${index}`}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          selectReferenceMention(kind, label, index);
                        }}
                      >
                        {kind === "Picture" ? <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={asset.previewUrl} alt="" />
                        </> : <span className="mention-kind-icon">{kind === "Video" ? "VIDEO" : "AUDIO"}</span>}
                        <span><strong>@{label}{index + 1}</strong><small title={asset.file.name}>{asset.file.name}</small></span>
                      </button>
                    )) : <div className="picture-mention-empty">{referenceTotal ? "没有匹配的参考素材" : "请先在上方添加图片、视频或音频"}</div>}
                  </div>
                )}
              </div>
            </div>

            <div className="name-row">
              <label><span>任务名称</span><input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={48} /></label>
              <label><span>Seed</span><input value={seed} onChange={(event) => setSeed(event.target.value.replace(/\D/g, ""))} disabled={randomSeed} inputMode="numeric" /></label>
              <label className="check-line"><input type="checkbox" checked={randomSeed} onChange={(event) => setRandomSeed(event.target.checked)} /><span>每次随机 Seed</span></label>
            </div>
          </section>

          <section className="latest-panel">
            <div className="section-heading compact"><div><span className="eyebrow">本次生成</span><h2>{showGenerationProgress ? "生成进度" : "最新输出"}</h2></div><button className="text-button" onClick={refresh}>刷新</button></div>
            {showGenerationProgress && generationProgress ? (
              <div className={`generation-progress-card ${generationProgress.state === "error" ? "failed" : ""}`}>
                <div className="generation-progress-stage">
                  <div className="generation-progress-center">
                    <span>{progressPhase}</span>
                    <strong>{generationProgress.state === "error" ? "!" : `${generationProgress.percent}%`}</strong>
                    <div className="generation-progress-track" aria-label={`生成进度 ${generationProgress.percent}%`}>
                      <i style={{ width: `${generationProgress.percent}%` }} />
                    </div>
                    <small>
                      {generationProgress.step > 0 && generationProgress.totalSteps > 0
                        ? `第 ${generationProgress.step} / ${generationProgress.totalSteps} 步 · `
                        : ""}
                      已耗时 {progressElapsed}
                    </small>
                  </div>
                </div>
                <div className="generation-progress-footer">
                  <p>{generationProgress.error || progressHistoryItem?.prompt || prompt}</p>
                  <div className="history-info-wrap">
                    <button
                      className="history-info-button"
                      type="button"
                      aria-label="查看本次生成参数"
                      aria-expanded={openHistoryInfo === "__progress__"}
                      onClick={() => setOpenHistoryInfo((current) => current === "__progress__" ? null : "__progress__")}
                    >!</button>
                    <div className={`history-info-popover ${openHistoryInfo === "__progress__" ? "open" : ""}`} role="dialog" aria-label="本次生成参数">
                      <dl>
                        <dt>生成模式</dt><dd>{MODE_NAMES[progressHistoryItem?.mode || mode]}</dd>
                        <dt>分辨率</dt><dd>{progressHistoryItem ? `${progressHistoryItem.width}×${progressHistoryItem.height}` : `${finalOutputWidth}×${finalOutputHeight}`}</dd>
                        <dt>时长</dt><dd>{historyDurationLabel(progressHistoryItem || { seconds: actualSeconds, frames }, " 秒")}</dd>
                        <dt>步数</dt><dd>{progressHistoryItem?.steps || steps}</dd>
                        <dt>种子</dt><dd>{progressHistoryItem?.seed || seed}</dd>
                        <dt>SageAttention</dt><dd>{(progressHistoryItem?.sage ?? effectiveSage) ? "已启用" : "未启用"}</dd>
                        <dt>Spectrum</dt><dd>{(progressHistoryItem?.spectrum ?? effectiveSpectrum) ? "已启用" : "未启用"}</dd>
                        <dt>Turbo</dt><dd>{(progressHistoryItem?.turbo ?? effectiveTurbo) ? "已启用" : "未启用"}</dd>
                        <dt>RTX 超分</dt><dd>{(progressHistoryItem?.rtxUpscale ?? effectiveRtxUpscale) ? `已启用 · ${progressHistoryItem?.rtxUpscaleScale || rtxUpscaleScale}×` : "未启用"}</dd>
                      </dl>
                    </div>
                  </div>
                </div>
              </div>
            ) : latest ? (
              <>{/* Generated media does not include a caption track. */}
                {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                <video className="latest-video" controls preload="metadata" src={mediaUrl(latest)} /><div className="latest-meta"><div><strong>{latest.filename}</strong><span>{latest.recovered ? "从输出目录恢复 · 原生成参数未记录" : `${latest.width}×${latest.height} · ${latest.frames}帧 · ${latest.steps}步 · Spectrum ${latest.spectrum ? "开" : "关"} · RTX超分 ${latest.rtxUpscale ? `${latest.rtxUpscaleScale}× ${latest.rtxUpscaleQuality}` : "关"}`}</span></div><a href={mediaUrl(latest)} download={latest.filename}>下载视频</a></div></>
            ) : (
              <div className="empty-output"><strong>还没有可播放输出</strong><span>完成任务后会自动出现在这里</span></div>
            )}
          </section>
          </div>

          <div className="side-column">

          <aside className="control-panel">
            <div className="submission-card">
              <div className="submission-heading">
                <span>本次任务</span>
                <strong>{finalOutputWidth}×{finalOutputHeight}</strong>
              </div>
              <div className="submission-summary">
                <span>{MODE_NAMES[mode]}</span>
                <span>{aspectRatio}</span>
                <span>{qualityPreset === "preview" ? "快速预览" : qualityPreset === "standard" ? "标准" : qualityPreset === "balanced" ? "均衡" : qualityPreset === "fast" ? "极速" : "自定义"} · {steps}步</span>
                <span>{actualSeconds.toFixed(2)}秒</span>
                <span>RTX {effectiveRtxUpscale ? `${rtxUpscaleScale}×` : "关"}</span>
              </div>
              {(message || error) && <div className={`feedback ${error ? "error" : "success"}`}>{error || message}</div>}
              <button className="generate-button" disabled={busy || !status?.online || !activeModeReady} onClick={submitGeneration}>
                {busy ? submissionStage || "正在提交…" : !status?.online ? "等待连接 ComfyUI" : !activeModeReady ? "当前后端缺少所需组件" : "提交生成任务"}
              </button>
            </div>

            <div className="control-section">
              <div className="control-title"><span>01</span><h3>快捷档位</h3></div>
              <div className="preset-options">
                {QUALITY_PRESETS.map((preset) => (
                  <button
                    type="button"
                    key={preset.id}
                    className={qualityPreset === preset.id ? "active" : ""}
                    disabled={preset.id === "fast" && status?.online && !capabilities?.turboReady}
                    onClick={() => applyQualityPreset(preset.id)}
                  >
                    <strong>{preset.label}</strong><span>{preset.detail}</span>
                  </button>
                ))}
                <button type="button" className={qualityPreset === "custom" ? "active custom" : "custom"} disabled>
                  <strong>自定义</strong><span>手动调整后启用</span>
                </button>
              </div>
              <p className="control-help">快速预览会设为480P、4秒、关闭视频超分，并优先启用当前可用的Turbo v4＋SageAttention；Turbo不可用时才降级到可用的LightX2V或原生短采样。其他档位只调整步数、Turbo和Spectrum。</p>
            </div>

            <div className="control-section">
              <div className="control-title"><span>02</span><h3>画面规格</h3></div>
              <div className="option-label"><span>画幅比例</span><strong>{ASPECT_RATIOS[aspectRatio].hint}</strong></div>
              <div className="resolution-options aspect-ratio-options">
                {(Object.keys(ASPECT_RATIOS) as AspectRatioKey[]).map((key) => (
                  <button type="button" key={key} className={aspectRatio === key ? "active" : ""} onClick={() => setAspectRatio(key)}>
                    <strong>{ASPECT_RATIOS[key].label}</strong><small>{ASPECT_RATIOS[key].hint}</small>
                  </button>
                ))}
              </div>
              <div className="option-label"><span>清晰度档位</span><strong>{size.width}×{size.height}</strong></div>
              <div className="resolution-options">
                {(Object.keys(RESOLUTIONS) as Array<Exclude<ResolutionKey, "custom">>).map((key) => (
                  <button key={key} className={resolution === key ? "active" : ""} onClick={() => setResolution(key)}>
                    <strong>{RESOLUTIONS[key].label}</strong><small>{getFrameSize(key, aspectRatio).width}×{getFrameSize(key, aspectRatio).height}</small>
                  </button>
                ))}
              </div>
              <details className="advanced-resolution">
                <summary>自定义分辨率</summary>
                <p>宽高须为32的倍数，最大边2560，总像素不超过2560×1440。</p>
                <button type="button" className={resolution === "custom" && customWidth === "2560" && customHeight === "1440" ? "active" : ""} onClick={() => { setCustomWidth("2560"); setCustomHeight("1440"); setResolution("custom"); }}>2560×1440 预设</button>
                <div className="custom-resolution-inputs">
                  <label><span>宽度</span><input inputMode="numeric" value={customWidth} onChange={(event) => { setCustomWidth(event.target.value.replace(/\D/g, "")); setResolution("custom"); }} /></label>
                  <span>×</span>
                  <label><span>高度</span><input inputMode="numeric" value={customHeight} onChange={(event) => { setCustomHeight(event.target.value.replace(/\D/g, "")); setResolution("custom"); }} /></label>
                </div>
                {customSizeError && <div className="micro-warning">{customSizeError}</div>}
              </details>
              {(mode === "first" || mode === "first-last") && <>
                <div className="option-label"><span>首尾帧适配</span><strong>{frameFit === "cover" ? "居中裁切" : "拉伸填满"}</strong></div>
                <div className="output-fit-options">
                  <button type="button" className={frameFit === "cover" ? "active" : ""} onClick={() => setFrameFit("cover")}>居中裁切</button>
                  <button type="button" className={frameFit === "stretch" ? "active" : ""} onClick={() => setFrameFit("stretch")}>拉伸填满</button>
                </div>
                <div className="micro-warning">默认使用居中裁切，不会再静默拉伸；选择“拉伸填满”时可能改变人物或物体比例。</div>
              </>}
              {is8GbProfile && <div className="micro-warning">8GB档可尝试720P与1080P；480P是默认安全档，分辨率越高越可能显存不足或速度极慢。</div>}
              {riskConfirmationRequired && (
                <div className="risk-box danger">
                  <strong>显存风险较高</strong>
                  <span>{size.width}×{size.height} · {(generationPixels / 1_000_000).toFixed(2)}MP。系统只提示风险，不限制提交；确认后仍可继续。</span>
                  <label className="risk-confirmation">
                    <input
                      aria-label="我已了解风险，仍然提交"
                      type="checkbox"
                      checked={riskAcknowledged}
                      onChange={(event) => setAcknowledgedRiskKey(event.target.checked ? currentRiskKey : "")}
                    />
                    <span>我已了解风险，仍然提交</span>
                  </label>
                </div>
              )}
            </div>

            <div className="control-section">
              <div className="control-title"><span>03</span><h3>时长与帧数</h3></div>
              <div className="value-readout">
                <strong>{seconds}<small>秒目标</small></strong><span>→</span><strong>{frames}<small>合法帧</small></strong><span>→</span><strong>{actualSeconds.toFixed(2)}<small>秒实际</small></strong>
              </div>
              <input className="range" type="range" min="1" max="15" step="1" value={seconds} onChange={(event) => setSeconds(Number(event.target.value))} />
              <div className="range-labels"><span>1秒</span><span>15秒</span></div>
            </div>

            <div className="control-section">
              <div className="control-title"><span>04</span><h3>手动采样参数</h3></div>
              <div className="step-readout"><strong>{steps}</strong><span>步</span><em>{classicTurboActive ? "Turbo v4 推荐 6步" : effectiveAccelerationModel === "lightx2v-544p-v1" ? "推荐 8步" : effectiveAccelerationModel === "lightx2v-768p-v1" ? "推荐 4步" : steps <= 8 ? "实验区间" : steps === 10 ? "均衡速度" : steps === 20 ? "标准出片" : "自定义"}</em></div>
              <input className="range" type="range" min={effectiveTurbo ? 4 : 5} max="30" step="1" value={steps} onChange={(event) => { setSteps(Number(event.target.value)); setQualityPreset("custom"); }} />
              <div className="range-labels"><span>{effectiveTurbo ? "4～30 可调" : "5～8 实验"}</span><span>{effectiveTurbo ? "推荐值优先" : "20 标准"}</span><span>30步</span></div>
              {effectiveTurbo && <div className="micro-warning">推荐步数不是锁定值；Turbo v4推荐6步，LightX2V按所选版本推荐4步或8步。</div>}
              {!effectiveTurbo && steps <= 8 && effectiveSpectrum && <div className="micro-warning">Spectrum 保守配置在低步数下可能几乎没有预测步骤。</div>}
            </div>

            <div className="control-section">
              <div className="control-title"><span>05</span><h3>加速链</h3><button type="button" className="help-tooltip" aria-label="查看加速模型说明" data-tip="括号内是推荐起点，不是固定限制。LightX2V 544p版推荐480P/8步，768p版推荐720P/4步；分辨率和步数仍可手动调整。">!</button></div>
              <label className="switch-row"><span><strong>SageAttention</strong><small>{capabilities?.sageAvailable ? "H3节点级注意力优化；可与另一条加速链组合" : "后端未安装KJNodes或SageAttention"}</small></span><input aria-label="SageAttention" type="checkbox" checked={effectiveSage} disabled={!capabilities?.sageAvailable || capabilities?.ggufMode} onChange={(event) => setSage(event.target.checked)} /></label>
              <label className="switch-row"><span><strong>Spectrum</strong><small>{!capabilities?.spectrumAvailable ? "后端未安装" : effectiveTurbo ? "当前加速模型路线不叠加" : "保守预测参数；结果可能与原生路径不同"}</small></span><input aria-label="Spectrum" type="checkbox" checked={effectiveSpectrum} disabled={!capabilities?.spectrumAvailable || capabilities?.ggufMode || effectiveTurbo} onChange={(event) => { setSpectrum(event.target.checked); setQualityPreset("custom"); }} /></label>
              <div className="acceleration-compatibility"><strong>组合规则</strong><span>Sage 可叠加；Spectrum 使用原生采样路线；Turbo / LightX2V 使用独立路线。</span></div>
              <div className="acceleration-options">
                <button type="button" className={accelerationModel === "none" ? "active" : ""} onClick={() => applyAccelerationModel("none")}><strong>原生</strong><small>不加载加速 LoRA</small></button>
                <button type="button" className={accelerationModel === "turbo4" ? "active" : ""} disabled={!capabilities?.turboReady} onClick={() => applyAccelerationModel("turbo4")}><strong>Turbo v4 新版</strong><small>{capabilities?.turboReady ? "推荐 6步 · 可调" : "未安装"}</small></button>
                <button type="button" className={accelerationModel === "lightx2v-544p-v1" ? "active" : ""} disabled={!capabilities?.lightx2v544Ready || mode === "reference"} onClick={() => applyAccelerationModel("lightx2v-544p-v1")}><strong>LightX2V 8步 544p v1.0</strong><small>{capabilities?.lightx2v544Ready ? (mode === "reference" ? "全能参考模式不适用" : "推荐 480P / 8步") : "未安装"}</small></button>
                <button type="button" className={accelerationModel === "lightx2v-768p-v1" ? "active" : ""} disabled={!capabilities?.lightx2v768Ready || mode === "reference"} onClick={() => applyAccelerationModel("lightx2v-768p-v1")}><strong>LightX2V 4步 768p v1.0</strong><small>{capabilities?.lightx2v768Ready ? (mode === "reference" ? "全能参考模式不适用" : "推荐 720P / 4步") : "未安装"}</small></button>
              </div>
              {classicTurboActive && <label className="switch-row"><span><strong>Turbo 低显存合并</strong><small>显存更低，量化模型可能稍软</small></span><input aria-label="Turbo 低显存合并" type="checkbox" checked={turboLowVram} onChange={(event) => setTurboLowVram(event.target.checked)} /></label>}
              <label className="switch-row"><span><strong>二采增强（实验）</strong><small>{capabilities?.secondPassAvailable ? "作为独立增强层用于当前模式与参数：先生成低分辨率原片，再用BF16潜变量放大并进行3步生成式重绘" : (capabilities?.secondPassUnavailableReason || "等待后端能力检测")}</small></span><input aria-label="二采增强" type="checkbox" checked={effectiveSecondPass} disabled={!secondPassEligible} onChange={(event) => { setSecondPass(event.target.checked); if (event.target.checked && classicTurboActive) setTurboLowVram(true); }} /></label>
              {secondPass && !secondPassEligible && <div className="micro-warning">后端需要安装并识别BF16潜变量放大组件后才能开启二采。</div>}
              {effectiveSecondPass && <div className="micro-warning">二采适用于文生、首帧、首尾帧和全能参考，并沿用当前画幅、分辨率、步数、加速与注意力设置。二采固定追加3步，会耗费接近再次生成的时间，并可能重绘人脸与构图；一采原片会同时保留。</div>}
              <div className="locked-row"><span>采样链</span><strong>{classicTurboActive ? "MiniMax H3 Turbo" : effectiveAccelerationModel.startsWith("lightx2v-") ? "LightX2V · Euler" : "res_multistep"}</strong></div>
            </div>

            <div className="control-section custom-lora-section">
              <div className="control-title"><span>LoRA</span><h3>我的 LoRA</h3><button type="button" className="text-button" onClick={() => setLoraManagerOpen((current) => !current)}>{loraManagerOpen ? "收起" : "导入管理"}</button></div>
              <p className="control-help">仅复制本地 .safetensors；类型由你标记，程序只检查是否像 H3 LoRA，不判断画面好坏。</p>
              {!desktopBridgeAvailable && <div className="micro-warning">请在 PRISM H3 桌面版中导入本地 LoRA。</div>}
              {loraManagerOpen && <div className="lora-import-panel">
                <div className="lora-category-options">
                  <button type="button" className={loraImportCategory === "style" ? "active" : ""} onClick={() => setLoraImportCategory("style")}>风格 LoRA</button>
                  <button type="button" className={loraImportCategory === "character" ? "active" : ""} onClick={() => setLoraImportCategory("character")}>人物 / 主体 LoRA</button>
                </div>
                <input value={loraImportName} onChange={(event) => setLoraImportName(event.target.value)} placeholder="显示名称（可留空使用文件名）" maxLength={80} />
                <input value={loraImportTriggerWords} onChange={(event) => setLoraImportTriggerWords(event.target.value)} placeholder="触发词（可选）" maxLength={300} />
                <input value={loraImportSource} onChange={(event) => setLoraImportSource(event.target.value)} placeholder="来源备注，例如 C站作品页（可选）" maxLength={300} />
                <input value={loraImportLicense} onChange={(event) => setLoraImportLicense(event.target.value)} placeholder="授权 / 使用限制备注（可选）" maxLength={300} />
                <button type="button" className="lora-import-button" disabled={!desktopBridgeAvailable || Boolean(loraBusy)} onClick={() => void importCustomLora()}>{loraBusy === "import" ? "正在校验并复制…" : "选择本地 .safetensors"}</button>
                <small>原文件保持不动；副本保存到配套后端 models/loras/PRISM_USER。</small>
              </div>}
              <div className="custom-lora-list">
                <button type="button" className={selectedCustomLoraIds.length === 0 ? "custom-lora-card active" : "custom-lora-card"} onClick={() => setSelectedCustomLoraIds([])}><strong>不使用自定义 LoRA</strong><small>清空当前全部 LoRA 选择</small></button>
                {customLoras.map((item) => {
                  const branchCompatible = item.targetBranch === "h3" || (mode === "reference" ? item.targetBranch === "ref2va" : item.targetBranch === "fl2va");
                  const ready = item.enabled && item.status === "ready" && !capabilities?.ggufMode && branchCompatible;
                  const selected = selectedCustomLoraIds.includes(item.id);
                  return <div className={`custom-lora-card ${selected ? "active" : ""} ${ready ? "" : "unavailable"}`} key={item.id}>
                    <button type="button" className="custom-lora-select" disabled={!ready} onClick={() => { setSelectedCustomLoraIds((current) => selected ? current.filter((id) => id !== item.id) : [...current, item.id]); if (accelerationModel.startsWith("lightx2v-")) setAccelerationModel("none"); }}>
                      <span><strong>{item.displayName}</strong><em>{item.category === "style" ? "风格" : "人物 / 主体"} · {item.targetBranch.toUpperCase()}</em></span>
                      <small>{ready ? (selected ? `已启用 · 叠加顺序 ${selectedCustomLoraIds.indexOf(item.id) + 1}` : "点击加入当前叠加") : !item.enabled ? "已移出使用列表，文件仍保留" : capabilities?.ggufMode ? "GGUF 档暂不可用" : !branchCompatible ? "与当前生成模式分支不匹配" : item.validationMessage}</small>
                    </button>
                    <label className="lora-strength"><span>强度 {item.strength.toFixed(2)}</span><input type="range" min="0.05" max="2" step="0.05" value={item.strength} disabled={!ready} onChange={(event) => setCustomLoras((current) => current.map((entry) => entry.id === item.id ? { ...entry, strength: Number(event.target.value) } : entry))} onPointerUp={(event) => void updateCustomLora(item, { strength: Number((event.target as HTMLInputElement).value) })} onBlur={(event) => void updateCustomLora(item, { strength: Number(event.target.value) })} /></label>
                    <div className="custom-lora-actions">{item.triggerWords && item.enabled && <button type="button" onClick={() => insertLoraTriggerWords(item)}>加入触发词</button>}<button type="button" disabled={loraBusy === item.id} onClick={() => void updateCustomLora(item, { enabled: !item.enabled })}>{item.enabled ? "移出列表" : "恢复到列表"}</button><button type="button" className="danger-text" disabled={loraBusy === item.id} onClick={() => void deleteCustomLora(item)}>删除文件</button></div>
                  </div>;
                })}
              </div>
              {effectiveCustomLoras.length > 0 && <div className="micro-warning">当前叠加 {effectiveCustomLoras.length} 个：{effectiveCustomLoras.map((item) => `${item.displayName} ${item.strength.toFixed(2)}`).join(" → ")}。按显示顺序依次加载，可与原生或 Turbo v4 组合。</div>}
              {selectedCustomLoraIds.length > 0 && effectiveAccelerationModel.startsWith("lightx2v-") && <div className="micro-warning">自定义 LoRA 与 LightX2V 暂未开放叠加。</div>}
            </div>

            <div className="control-section">
              <div className="control-title"><span>06</span><h3>生成后处理</h3></div>
              <label className="switch-row"><span><strong>生成后自动人脸精修</strong><small>{capabilities?.autoFaceRefineAvailable ? "自动从原片提取人脸参考；8步精修，保留原片和精修版。会增加耗时，表情可能变化。" : `当前后端缺少：${capabilities?.autoFaceRefineUnavailableReason || "人脸精修组件，等待检测"}`}</small></span><input aria-label="生成后自动人脸精修" type="checkbox" checked={autoFaceRefine} disabled={!autoFaceRefine && !capabilities?.autoFaceRefineAvailable} onChange={event => setAutoFaceRefine(event.target.checked)} /></label>
              <div className="postprocess-badge">独立生成后处理 · 不受档位影响</div>
              <label className="switch-row"><span><strong>生成后逐帧超分</strong><small>{capabilities?.videoSuperResolutionBackend === "model" ? `${rtxUpscaleScale <= 2 ? capabilities.selected.upscaleModel2x : capabilities.selected.upscaleModel4x} · Linux 云端兼容` : capabilities?.videoSuperResolutionBackend === "rtx" ? "NVIDIA RTX Video Super Resolution" : capabilities?.rtxSuperResolutionUnavailableReason || "后端未安装超分模型或运行时"}</small></span><input aria-label="视频超分" type="checkbox" checked={effectiveRtxUpscale} disabled={!capabilities?.videoSuperResolutionAvailable} onChange={(event) => setRtxUpscale(event.target.checked)} /></label>
              <div className="option-label"><span>输出画幅</span><strong>{cropDelivery && deliveryCropAvailable ? "交付画幅" : "保持比例"}</strong></div>
              <div className="output-fit-options">
                <button type="button" className={!cropDelivery || !deliveryCropAvailable ? "active" : ""} onClick={() => setCropDelivery(false)}>保持比例</button>
                <button type="button" className={cropDelivery && deliveryCropAvailable ? "active" : ""} disabled={!deliveryCropAvailable} onClick={() => setCropDelivery(true)}>裁切到交付尺寸</button>
              </div>
              {effectiveRtxUpscale && <>
                <div className="option-label"><span>放大倍率</span><strong>{rtxUpscaleScale}×</strong></div>
                <div className="resolution-options rtx-scale-options">
                  {[1.5, 2, 3, 4].map((scale) => <button key={scale} className={rtxUpscaleScale === scale ? "active" : ""} onClick={() => setRtxUpscaleScale(scale)}><strong>{scale}×</strong><small>逐帧放大</small></button>)}
                </div>
                <div className="option-label"><span>处理质量</span><strong>{rtxUpscaleQuality}</strong></div>
                <div className="resolution-options rtx-quality-options">
                  {(["LOW", "MEDIUM", "HIGH", "ULTRA"] as const).map((quality) => <button key={quality} className={rtxUpscaleQuality === quality ? "active" : ""} onClick={() => setRtxUpscaleQuality(quality)}><strong>{quality}</strong></button>)}
                </div>
                <div className="micro-warning">高倍率会显著增加处理时间和显存占用。</div>
              </>}
              <div className="final-output-readout"><span>最终输出尺寸</span><strong>{finalOutputWidth}×{finalOutputHeight}</strong><small>{effectiveRtxUpscale ? `${capabilities?.videoSuperResolutionBackend === "model" ? "AI 模型" : "RTX"} ${rtxUpscaleScale}×` : "未启用视频超分"}</small></div>
            </div>
          </aside>

          <section className="queue-panel">
            <div className="queue-panel-heading">
              <div className="queue-title"><span className="eyebrow">运行状态</span><h2><span>任务</span><span>队列</span></h2></div>
              <div className="queue-stats"><span>运行 <strong>{status?.running ?? 0}</strong></span><span>等待 <strong>{status?.pending ?? 0}</strong></span></div>
              <div className="queue-actions">
                <button onClick={() => queueAction("interrupt")} disabled={!status?.running || Boolean(queueBusy)}>取消当前任务</button>
                <button onClick={() => queueAction("clear")} disabled={!status?.pending || Boolean(queueBusy)}>清空全部等待</button>
              </div>
            </div>
            {queueItems.length > 0 ? (
              <div className="queue-list">
                {queueItems.map(({ promptId, state: queueState, position, item, job }) => (
                  <div
                    className={`queue-item ${queueState}${queueDragOverPromptId === promptId ? " drag-over" : ""}${queueDraggedPromptId === promptId ? " dragging" : ""}${queueDropSettlingPromptId === promptId ? " drop-settling" : ""}`}
                    key={promptId}
                    ref={(element) => { queueItemRefs.current[promptId] = element; }}
                    draggable={queueState === "pending" && !queueBusy}
                    onDragStart={queueState === "pending" ? (event) => {
                      const promptIds = (status?.pendingJobs || []).map((job) => job.promptId);
                      queuePreviewPromptIdsRef.current = promptIds;
                      queueDropCommittedRef.current = false;
                      setQueuePreviewPromptIds(promptIds);
                      setQueueDraggedPromptId(promptId);
                      setQueueDragPointer({ x: event.clientX, y: event.clientY });
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", promptId);
                      const emptyDragImage = document.createElement("canvas");
                      emptyDragImage.width = 1;
                      emptyDragImage.height = 1;
                      event.dataTransfer.setDragImage(emptyDragImage, 0, 0);
                    } : undefined}
                    onDrag={queueState === "pending" ? updateQueueDragPointer : undefined}
                    onDragOver={queueState === "pending" ? (event) => previewPendingTask(event, promptId) : undefined}
                    onDrop={queueState === "pending" ? dropPendingTask : undefined}
                    onDragEnd={queueState === "pending" ? () => {
                      if (!queueDropCommittedRef.current) {
                        setQueuePreviewPromptIds([]);
                        queuePreviewPromptIdsRef.current = [];
                        setQueueDragOverPromptId("");
                      }
                      setQueueDraggedPromptId("");
                      setQueueDragPointer(null);
                    } : undefined}
                  >
                    <span className="queue-order">{queueState === "running" ? "运行" : `#${position}`}</span>
                    <div className="queue-item-copy">
                      <strong>{job.kind === "face-refine" ? `人脸精修 · ${job.title || job.source || "视频"}` : job.kind === "upscale" ? `视频超分 · ${job.title || job.source || "外部视频"}` : item?.prompt || (job.kind === "long-video" ? "无缝长视频任务" : "正在读取任务提示词…")}</strong>
                      <span>{job.kind === "upscale" ? `${job.scale || "—"}× · ${job.quality || "AI 模型"} · 独立超分队列` : item ? `${MODE_NAMES[item.mode]} · ${item.width}×${item.height} · ${historyDurationLabel(item, "秒")} · ${item.steps}步` : promptId}</span>
                      {queueState === "pending" && <span className="queue-drag-hint">⋮⋮ 拖动调整顺序</span>}
                    </div>
                    <div className="queue-item-actions">
                      {queueState === "pending" && <>
                        <button type="button" disabled={Boolean(queueBusy) || position === 1} onClick={() => movePendingTask(promptId, 0, "任务已置顶")}>置顶</button>
                        <button type="button" disabled={Boolean(queueBusy) || position === 1} onClick={() => movePendingTask(promptId, position - 2, "任务已上移")}>上移</button>
                        <button type="button" disabled={Boolean(queueBusy) || position === (status?.pendingJobs || []).length} onClick={() => movePendingTask(promptId, position, "任务已下移")}>下移</button>
                      </>}
                      <button
                        type="button"
                        className="queue-cancel-button"
                        disabled={Boolean(queueBusy)}
                        onClick={() => queueAction(queueState === "running" ? "interrupt" : "cancel-pending", promptId)}
                      >
                        {queueBusy === promptId ? "取消中…" : queueState === "running" ? (job.kind === "upscale" ? "取消超分" : "取消生成") : "取消排队"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="queue-empty">当前没有运行或等待中的任务</div>
            )}
            {queueDragPointer && draggedQueueEntry && (
              <div
                className="queue-drag-preview"
                aria-hidden="true"
                style={{
                  left: Math.min(Math.max(queueDragPointer.x, 180), window.innerWidth - 180),
                  top: Math.max(queueDragPointer.y, 74),
                }}
              >
                <span>移动任务</span>
                <strong>{draggedQueueEntry.item?.prompt || draggedQueueEntry.job.title || draggedQueueEntry.promptId}</strong>
                <small>放到等待队列第 {draggedQueueTargetPosition} 位</small>
              </div>
            )}
          </section>
          </div>
        </div>
      ) : view === "long" ? (
        <LongVideoWorkbench
          online={Boolean(status?.online)}
          lowVram={is8GbProfile}
          motionContextAvailable={Boolean(capabilities?.motionContextAvailable)}
          sageAvailable={Boolean(capabilities?.sageAvailable)}
          spectrumAvailable={Boolean(capabilities?.spectrumAvailable)}
          turboReady={Boolean(capabilities?.turboReady)}
          lightx2v544Ready={Boolean(capabilities?.lightx2v544Ready)}
          lightx2v768Ready={Boolean(capabilities?.lightx2v768Ready)}
          restoreRequest={longVideoRestore}
          onRestoreHandled={() => setLongVideoRestore(null)}
        />
      ) : view === "face-refine" ? (
        <FaceRefineWorkbench source={faceSource} onQueued={promptId => { jobKindsRef.current[promptId] = "face-refine"; }} />
      ) : view === "upscale" ? (
        <div className="upscale-workspace">
          <section className="upscale-panel">
            <div className="section-heading"><div><span className="eyebrow">独立后处理</span><h2>RTX 视频超分</h2><p>可拖入本地视频，也可从生成历史选择；保留原音轨、帧率和时长。</p></div></div>
            <input ref={upscaleInputRef} type="file" accept={VIDEO_ACCEPT} hidden onChange={(event) => chooseUpscaleFile(event.target.files?.[0] || null)} />
            <button
              type="button"
              className={`upscale-dropzone ${upscaleFile ? "has-file" : ""}`}
              onClick={() => upscaleInputRef.current?.click()}
              onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
              onDrop={(event) => { event.preventDefault(); chooseUpscaleFile(Array.from(event.dataTransfer.files)[0] || null); }}
            >
              {upscalePreviewUrl && <>
                <video className="upscale-dropzone-cover" muted playsInline preload="metadata" src={upscalePreviewUrl} />
                <span className="upscale-dropzone-shade" />
              </>}
              <span className="upscale-dropzone-copy">
                <strong>{upscaleFile ? upscaleFile.name : "拖入视频或点击选择"}</strong>
                <span>{upscaleFile ? `${formatFileSize(upscaleFile.size)} · 可重新选择` : "MP4 / MOV / WEBM / MKV · 最大250MB"}</span>
              </span>
              {(upscaleBusy || showUpscaleProgress) && <span className={`upscale-inline-progress ${upscaleProgress?.state === "error" ? "failed" : ""}`}>
                <span className="upscale-inline-progress-copy">
                  <strong>{upscaleBusy && !upscaleProgress ? "正在上传并提交" : upscaleProgress?.phase}</strong>
                  <em>{upscaleBusy && !upscaleProgress ? "准备任务…" : `${upscaleProgress?.percent || 0}% · 已耗时 ${upscaleProgressElapsed}`}</em>
                </span>
                <span className="upscale-inline-progress-track"><i style={{ width: `${upscaleBusy && !upscaleProgress ? 2 : upscaleProgress?.percent || 0}%` }} /></span>
              </span>}
            </button>
            <div className="upscale-controls">
              <div className="control-section">
                <div className="option-label"><span>放大倍率</span><strong>{standaloneUpscaleScale}×</strong></div>
                <div className="preset-options">{[1.5, 2, 3, 4].map((scale) => <button type="button" key={scale} className={standaloneUpscaleScale === scale ? "active" : ""} onClick={() => setStandaloneUpscaleScale(scale)}><strong>{scale}×</strong></button>)}</div>
              </div>
              <div className="control-section">
                <div className="option-label"><span>质量</span><strong>{standaloneUpscaleQuality}</strong></div>
                <select value={standaloneUpscaleQuality} onChange={(event) => setStandaloneUpscaleQuality(event.target.value as typeof standaloneUpscaleQuality)}><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>ULTRA</option></select>
              </div>
            </div>
            {(message || error) && <div className={`feedback ${error ? "error" : "success"}`} role={error ? "alert" : "status"}>{error || message}</div>}
            <button className="generate-button" disabled={!upscaleFile || upscaleBusy || !capabilities?.videoSuperResolutionAvailable || !status?.online} onClick={submitStandaloneUpscale}>{upscaleBusy ? "正在上传并提交…" : !status?.online ? "等待连接 ComfyUI" : !capabilities?.videoSuperResolutionAvailable ? "当前后端没有可用超分模型" : "提交独立超分任务"}</button>
            {upscaleQueueJobs.length > 0 && <div className="upscale-queue-list" aria-label="超分任务队列">
              {upscaleQueueJobs.map((job) => <div className={job.state} key={job.promptId}>
                <span>{job.state === "running" ? "处理中" : `排队 #${job.position}`}</span>
                <strong>{job.title || job.source || "视频超分"}</strong>
                <em>{job.scale || "—"}× · {job.quality || "AI 模型"}</em>
                <button type="button" disabled={Boolean(queueBusy)} onClick={() => queueAction(job.state === "running" ? "interrupt" : "cancel-pending", job.promptId)}>{queueBusy === job.promptId ? "取消中…" : "取消"}</button>
              </div>)}
            </div>}
          </section>
          <section className="history-gallery-panel">
            <div className="section-heading compact"><div><span className="eyebrow">本地资产</span><h2>超分历史</h2></div><span>共 {upscaleHistory.length} 条</span></div>
            {upscaleHistory.length ? <div className="history-card-grid">{upscaleHistory.map((item) => <article className={`history-card ${item.status === "error" ? "failed" : ""}`} key={item.promptId}>
              <div className="history-video-shell upscale-history-video">{item.status === "success"
                ? <UpscaleComparison item={item} />
                : <div className="history-video-placeholder"><strong>{item.status === "error" ? "超分失败" : "超分处理中"}</strong><span>{item.error || "任务完成后自动显示视频"}</span></div>}</div>
              <div className="history-card-body"><div className="history-card-topline"><span className={`history-card-status ${item.status === "error" ? "error" : item.status === "running" ? "running" : ""}`}>{item.status === "success" ? "已完成" : item.status === "error" ? "失败" : "处理中"}</span><time>{formatDate(item.startedAt)}</time></div><p className="upscale-source">{item.source}</p><div className="history-card-actions"><span>{item.scale}× · {item.quality}</span>{item.status === "success" && <><button type="button" onClick={() => void openUpscaleMedia(item)}>打开文件</button><button type="button" onClick={() => void openUpscaleMedia(item, true)}>打开所在文件夹</button><a href={mediaUrl(item)} download={item.filename}>下载</a></>}</div></div>
            </article>)}</div> : <div className="empty-history"><strong>还没有超分历史</strong><span>拖入本地视频，或从生成历史点击“再次超分”。</span></div>}
          </section>
        </div>
      ) : (
        <div className="history-workspace">
          {selectedItems.length > 0 && (
            <section className="compare-stage">
              <div className="section-heading"><div><span className="eyebrow">成片复盘</span><h2>同步对比</h2></div><span className="selection-note">已选 {selected.length}/4</span></div>
              <div className={`video-grid count-${selectedItems.length}`}>
                {selectedItems.map((item) => (
                  <figure key={item.promptId}>
                    {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                    <video ref={(element) => { videoRefs.current[item.promptId] = element; }} src={mediaUrl(item)} preload="metadata" muted={selectedItems.length > 1} />
                    <figcaption><strong>{item.steps}步 · RTX超分 {item.rtxUpscale ? `${item.rtxUpscaleScale}×` : "关"}</strong><span>{item.width}×{item.height} · Seed {item.seed}</span></figcaption>
                  </figure>
                ))}
              </div>
              <div className="sync-controls"><button onClick={playAll}>全部播放</button><button onClick={pauseAll}>全部暂停</button><input type="range" min="0" max={Math.max(...selectedItems.map((item) => historyDurationSeconds(item.seconds, item.frames)), 1)} step="0.04" value={compareTime} onChange={(event) => seekAll(Number(event.target.value))} /><span>{compareTime.toFixed(2)}s</span></div>
            </section>
          )}

          <section className="history-category-bar" aria-label="生成历史分类">
            <div className="history-category-tabs" role="tablist" aria-label="切换生成历史分类">
              <button type="button" role="tab" aria-selected={historyCategory === "all"} className={historyCategory === "all" ? "active" : ""} onClick={() => setHistoryCategory("all")}>全部 <span>{regularHistory.length + groupedLongVideoProjects.length}</span></button>
              <button type="button" role="tab" aria-selected={historyCategory === "short"} className={historyCategory === "short" ? "active" : ""} onClick={() => setHistoryCategory("short")}>单段视频 <span>{regularHistory.length}</span></button>
              <button type="button" role="tab" aria-selected={historyCategory === "long"} className={historyCategory === "long" ? "active" : ""} onClick={() => setHistoryCategory("long")}>无缝长视频 <span>{groupedLongVideoProjects.length}</span></button>
            </div>
            <button type="button" className="text-button" onClick={refresh}>刷新记录</button>
          </section>

          {historyCategory !== "short" && <section className="history-gallery-panel long-video-history-panel">
            <div className="section-heading compact"><div><span className="eyebrow">项目成片</span><h2>无缝长视频</h2><p className="history-intro">最终成片作为主记录保存，分段视频收在项目详情里。</p></div><span>共 {groupedLongVideoProjects.length} 个项目</span></div>
            {groupedLongVideoProjects.length > 0 ? <>
              <div className="long-video-history-grid">
              {visibleLongVideoProjects.map((project) => {
                const chainId = project.chainId || project.id;
                const segmentCount = Math.max(project.segmentCount || 0, project.segments.length);
                const orderedSegments = [...project.segments].sort((left, right) => (left.index || 0) - (right.index || 0));
                const completedSegments = orderedSegments.filter((segment) => Boolean(segment.media));
                const allSegmentsReady = segmentCount >= 2 && Array.from({ length: segmentCount }, (_, index) => orderedSegments.some((segment) => (segment.index || orderedSegments.indexOf(segment) + 1) === index + 1 && Boolean(segment.media))).every(Boolean);
                const statusLabel = project.finalMedia ? "已完成" : project.status === "assembling" ? "正在合并" : project.status === "running" ? "生成中" : completedSegments.length ? "未完成" : "待继续";
                const targetSeconds = orderedSegments.reduce((sum, segment) => sum + (segment.actualSeconds || segment.seconds || 0), 0);
                return <article className={`long-video-history-card ${project.finalMedia ? "complete" : "incomplete"}`} key={chainId}>
                  <div className="long-video-history-preview">
                    {project.finalMedia ? <>
                      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                      <video controls preload="metadata" src={mediaUrl(project.finalMedia)} />
                      <span className="history-duration">{targetSeconds ? `约 ${targetSeconds.toFixed(1)} 秒` : `${segmentCount} 段`}</span>
                    </> : <div className="history-video-placeholder"><strong>{statusLabel}</strong><span>已保存 {completedSegments.length}/{segmentCount || "—"} 个分段</span></div>}
                  </div>
                  <div className="long-video-history-body">
                    <div className="history-card-topline"><span className={`history-card-status ${project.finalMedia ? "" : project.status === "running" || project.status === "assembling" ? "running" : "error"}`}>{statusLabel}</span><time>{formatDate(project.updatedAt || project.createdAt || 0)}</time></div>
                    <div className="long-video-history-title"><strong>{project.title || "无缝长视频"}</strong><span>{chainId}</span></div>
                    <div className="long-video-history-summary"><span>{segmentCount} 段</span><span>已完成 {completedSegments.length} 段</span>{project.recovered && <span>磁盘恢复</span>}</div>
                    <div className="history-card-actions long-video-history-actions">
                      {project.finalMedia && <button type="button" onClick={() => void openManagedMedia(project.finalMedia!)}>打开成片</button>}
                      {project.finalMedia && <button type="button" onClick={() => void openManagedMedia(project.finalMedia!, true)}>打开所在文件夹</button>}
                      {project.finalMedia && <a href={mediaUrl(project.finalMedia)} download={project.finalMedia.filename}>下载最终长视频</a>}
                      {project.finalMedia && allSegmentsReady && <button type="button" onClick={() => restoreLongVideoProject(project, "inspect")}>回导演台修改</button>}
                      {!project.finalMedia && allSegmentsReady && <button type="button" disabled={!status?.online} onClick={() => restoreLongVideoProject(project, "assemble")}>{status?.online ? "重新合并现有分段" : "连接后可重新合并"}</button>}
                      {!project.finalMedia && !allSegmentsReady && <button type="button" onClick={() => restoreLongVideoProject(project, "inspect")}>返回导演台继续</button>}
                      {project.status !== "running" && project.status !== "assembling" && <button type="button" className="danger" disabled={historyBusy === `long:${chainId}`} onClick={() => void deleteLongVideoProject(project)}>{historyBusy === `long:${chainId}` ? "删除中…" : "删除项目"}</button>}
                    </div>
                    <details className="long-video-history-segments">
                      <summary>查看 {orderedSegments.length} 个分段</summary>
                      <div>{orderedSegments.map((segment, arrayIndex) => {
                        const index = segment.index || arrayIndex + 1;
                        return <div className="long-video-history-segment" key={`${chainId}-${index}`}><strong>S{String(index).padStart(2, "0")}</strong><span>{segment.media ? "已完成" : segment.status === "error" ? "失败" : "未完成"}</span>{segment.media && <><button type="button" onClick={() => void openManagedMedia(segment.media!)}>打开</button><a href={mediaUrl(segment.media)} download={segment.media.filename}>下载</a></>}</div>;
                      })}</div>
                    </details>
                  </div>
                </article>;
              })}
              </div>
              <HistoryPagination page={activeLongHistoryPage} totalPages={longHistoryPageCount} label="无缝长视频" onChange={setLongHistoryPage} />
            </> : <div className="empty-history"><strong>还没有无缝长视频项目</strong><span>完成或保存过的无缝长视频任务会显示在这里。</span></div>}
          </section>}

          {historyCategory !== "long" && <section className="history-gallery-panel single-video-history-panel">
            <div className="section-heading compact"><div><span className="eyebrow">本地资产</span><h2>单段生成历史</h2><p className="history-intro">独立生成的视频、提示词与参考图直接可见，生成参数按需展开。</p></div><div className="history-heading-actions"><span>共 {regularHistory.length} 条</span></div></div>
            {regularHistory.length > 0 ? <>
              <div className="history-card-grid">
                {visibleRegularHistory.map((item) => {
                  const successful = item.status === "success" && Boolean(item.filename);
                  const failed = item.status === "error";
                  const running = item.status === "running";
                  const cancelled = item.status === "cancelled";
                  const queued = item.status === "queued";
                  const statusLabel = successful ? "已完成" : failed ? "失败" : cancelled ? "已取消" : running ? "生成中" : "等待中";
                  const generationDuration = item.completedAt > item.startedAt
                    ? elapsedLabel(item.completedAt - item.startedAt)
                    : running
                      ? elapsedLabel(progressClock - item.startedAt)
                      : "未记录";
                  return (
                    <article className={`history-card ${failed ? "failed" : cancelled ? "cancelled" : ""}`} key={item.promptId}>
                      <div className="history-video-shell">
                        {successful ? <>
                          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                          <video controls preload="metadata" src={mediaUrl(item)} />
                          <span className="history-duration">{item.recovered ? "已恢复" : historyDurationLabel(item)}</span>
                        </> : (
                          <div className="history-video-placeholder"><strong>{failed ? "生成失败" : cancelled ? "任务已取消" : running ? "视频生成中" : "队列等待中"}</strong><span>{failed ? item.error || "ComfyUI 未生成视频" : cancelled ? "该任务不会自动重试" : "完成后会自动显示视频"}</span></div>
                        )}
                        <div className="history-info-wrap history-card-info">
                          <button className="history-info-button" type="button" aria-label="查看生成参数" aria-expanded={openHistoryInfo === item.promptId} onClick={() => setOpenHistoryInfo((current) => current === item.promptId ? null : item.promptId)}>!</button>
                          <div className={`history-info-popover ${openHistoryInfo === item.promptId ? "open" : ""}`} role="dialog" aria-label="生成参数">
                            <dl>
                              <dt>记录来源</dt><dd>{item.recovered ? "输出目录扫描" : "前端生成记录"}</dd>
                              <dt>生成模式</dt><dd>{item.recovered ? "未记录" : MODE_NAMES[item.mode]}</dd>
                              <dt>分辨率</dt><dd>{item.recovered ? "读取视频时识别" : `${item.width}×${item.height}`}</dd>
                              <dt>时长</dt><dd>{item.recovered ? "读取视频时识别" : historyDurationLabel(item, " 秒")}</dd>
                              <dt>生成用时</dt><dd>{generationDuration}</dd>
                              <dt>步数</dt><dd>{item.recovered ? "未记录" : item.steps}</dd>
                              <dt>种子</dt><dd>{item.recovered ? "未记录" : item.seed}</dd>
                              <dt>SageAttention</dt><dd>{item.sage ? "已启用" : "未启用"}</dd>
                              <dt>Spectrum</dt><dd>{item.spectrum ? "已启用" : "未启用"}</dd>
                              <dt>Turbo</dt><dd>{item.turbo ? "已启用" : "未启用"}</dd>
                              <dt>自定义 LoRA</dt><dd>{(item.customLoras || (item.customLora ? [item.customLora] : [])).length ? (item.customLoras || [item.customLora!]).map((lora) => `${lora.displayName} · ${Number(lora.strength || 1).toFixed(2)}`).join(" → ") : "未启用"}</dd>
                              <dt>RTX 超分</dt><dd>{item.rtxUpscale ? `已启用 · ${item.rtxUpscaleScale}×` : "未启用"}</dd>
                            </dl>
                          </div>
                        </div>
                      </div>
                      <div className="history-card-body">
                        <div className="history-card-topline"><div className="history-status-cluster"><span className={`history-card-status ${failed ? "error" : cancelled ? "cancelled" : running ? "running" : ""}`}>{statusLabel}</span>{((successful && (item.outputVariants?.length || 0) > 1) || (item.autoFaceRefine && (item.outputVariants?.length || 0) > 0)) && <button type="button" className="second-pass-history-tag" onClick={() => setSecondPassDetail(item)}>{item.autoFaceRefine ? "人脸精修 · 查看结果" : "二采 · 查看对比"}</button>}</div><time>{formatDate(item.startedAt)}</time></div>
                        <button className="history-card-prompt" type="button" title="点击查看完整提示词" onClick={() => setPromptDetail(item)}>{item.prompt || item.error || (item.recovered ? "从现有视频恢复，原提示词未记录" : "没有保存提示词")}</button>
                        <div className="history-card-footer">
                          <div className="history-reference-list" aria-label={`${item.references?.length || 0} 个参考素材`}>
                            {(item.references || []).slice(0, 4).map((reference, index) => (
                              reference.kind === "image" ? (
                                <button className="history-reference" type="button" key={`${reference.filename}-${index}`} title={`${reference.label} · 点击放大`} onClick={() => setHistoryReferencePreview(reference)}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={mediaUrl(reference)} alt={reference.label} />
                                </button>
                              ) : (
                                <span className="history-reference" key={`${reference.filename}-${index}`} title={reference.label}>
                                  {reference.kind === "video" ? (
                                  <video src={mediaUrl(reference)} muted preload="metadata" />
                                  ) : (
                                  <span className="history-reference-audio">音</span>
                                  )}
                                </span>
                              )
                            ))}
                            {!item.references?.length && <span className="history-no-reference">无参考素材</span>}
                          </div>
                          <div className="history-card-actions">
                            {successful && <button type="button" onClick={() => void openHistoryMedia(item)}>打开文件</button>}
                            {successful && <button type="button" onClick={() => void openHistoryMedia(item, true)}>打开所在文件夹</button>}
                            {successful && <button type="button" disabled={Boolean(historyBusy)} onClick={() => void prepareUpscaleFromHistory(item)}>再次超分</button>}
                            {successful && <button type="button" disabled={Boolean(historyBusy)} onClick={() => { setFaceSource({ url: mediaUrl(item), filename: item.filename || "history-video.mp4", requestId: Date.now() }); setView("face-refine"); }}>人脸精修</button>}
                            <button type="button" onClick={() => void reuseHistoryItem(item)} disabled={item.recovered || Boolean(historyBusy)}>{historyBusy === item.promptId ? "恢复中…" : "一键复用"}</button>
                            {successful && !item.recovered && <button type="button" className={selected.includes(item.promptId) ? "active" : ""} onClick={() => toggleCompare(item.promptId)}>{selected.includes(item.promptId) ? "移出对比" : "加入对比"}</button>}
                            {successful && <a href={mediaUrl(item)} download={item.filename}>下载</a>}
                            {(running || queued) && <button type="button" disabled={Boolean(queueBusy)} onClick={() => queueAction(running ? "interrupt" : "cancel-pending", item.promptId)}>{queueBusy === item.promptId ? "取消中…" : running ? "取消生成" : "取消排队"}</button>}
                            {!running && !queued && <button type="button" className="danger" disabled={historyBusy === item.promptId} onClick={() => deleteHistoryItem(item)}>{historyBusy === item.promptId ? "删除中…" : "删除"}</button>}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              <HistoryPagination page={activeShortHistoryPage} totalPages={shortHistoryPageCount} label="单段视频" onChange={setShortHistoryPage} />
            </> : (
              <div className="empty-history"><strong>还没有单段生成历史</strong><span>独立生成任务完成后会显示在这里。</span></div>
            )}
          </section>}
        </div>
      )}

      {promptDetail && (
        <div className="prompt-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setPromptDetail(null);
        }}>
          <section className="prompt-dialog" role="dialog" aria-modal="true" aria-labelledby="prompt-dialog-title">
            <div className="prompt-dialog-heading">
              <div><span className="eyebrow">生成历史</span><h2 id="prompt-dialog-title">完整提示词</h2></div>
              <button type="button" onClick={() => setPromptDetail(null)} aria-label="关闭完整提示词">×</button>
            </div>
            <pre>{promptDetail.prompt || promptDetail.error || "没有保存提示词"}</pre>
            <div className="prompt-dialog-actions">
              <button type="button" onClick={() => copyPromptText(promptDetail)}>复制提示词</button>
              <button type="button" onClick={() => setPromptDetail(null)}>关闭</button>
            </div>
          </section>
        </div>
      )}

      {secondPassDetail && (
        <div className="prompt-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSecondPassDetail(null);
        }}>
          <section className="second-pass-dialog" role="dialog" aria-modal="true" aria-labelledby="second-pass-dialog-title">
            <div className="prompt-dialog-heading">
              <div><h2 id="second-pass-dialog-title">{secondPassDetail.autoFaceRefine ? "原片与人脸精修结果" : "一采与二采对比"}</h2>{secondPassDetail.autoFaceRefine && secondPassDetail.error && <p role="alert">{secondPassDetail.error}</p>}</div>
              <button type="button" onClick={() => setSecondPassDetail(null)} aria-label="关闭结果对比">×</button>
            </div>
            <div className="second-pass-dialog-grid">
              {secondPassDetail.outputVariants?.map((variant) => (
                <article key={`${variant.role}-${variant.subfolder}-${variant.filename}`}>
                  <div><strong>{variant.label}</strong><span>{variant.filename}</span></div>
                  {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                  <video controls preload="metadata" src={mediaUrl(variant)} />
                  <a href={mediaUrl(variant)} download={variant.filename}>下载{variant.label}</a>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {previewAsset && (
        <div className="asset-lightbox" role="dialog" aria-modal="true" aria-label="素材预览">
          <div className="asset-lightbox-card">
            <div className="asset-lightbox-head">
              <div><strong>{previewRole === "first" ? "首帧实际参考" : previewRole === "last" ? "尾帧实际参考区域" : "参考图片完整画面"}</strong><span>{previewAsset.file.name}</span></div>
              <button type="button" onClick={() => setPreviewAsset(null)} aria-label="关闭预览">关闭</button>
            </div>
            <div className={`asset-lightbox-stage ${previewRole} ${previewRole === "reference" ? "" : frameFit}`} style={previewRole === "reference" ? undefined : { aspectRatio: `${size.width} / ${size.height}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewAsset.previewUrl} alt={previewAsset.file.name} />
            </div>
            <div className="asset-lightbox-meta">
              <span>{previewAsset.width}×{previewAsset.height}</span>
              <span>{ratioLabel(previewAsset.width, previewAsset.height)}</span>
              <span>{formatFileSize(previewAsset.file.size)}</span>
              <span>{previewAsset.file.type || "图片文件"}</span>
            </div>
          </div>
        </div>
      )}

      {historyReferencePreview && (
        <div className="asset-lightbox" role="dialog" aria-modal="true" aria-label="历史参考图预览">
          <div className="asset-lightbox-card">
            <div className="asset-lightbox-head">
              <div><strong>{historyReferencePreview.label}</strong><span>{historyReferencePreview.originalName || historyReferencePreview.filename}</span></div>
              <button type="button" onClick={() => setHistoryReferencePreview(null)} aria-label="关闭历史参考图预览">关闭</button>
            </div>
            <div className="asset-lightbox-stage reference">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mediaUrl(historyReferencePreview)} alt={historyReferencePreview.label} />
            </div>
            <div className="asset-lightbox-meta">
              {historyReferencePreview.width && historyReferencePreview.height && <span>{historyReferencePreview.width}×{historyReferencePreview.height}</span>}
              {historyReferencePreview.width && historyReferencePreview.height && <span>{ratioLabel(historyReferencePreview.width, historyReferencePreview.height)}</span>}
              <span>历史记录本地素材</span>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

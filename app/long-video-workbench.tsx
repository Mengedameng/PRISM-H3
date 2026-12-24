"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import type { AccelerationModel } from "@/lib/h3-workflow";
import { compileSelectedPictureMentions, findReferenceMention, remapPictureReferences } from "@/lib/reference-mentions";

type SegmentStatus = "waiting" | "queued" | "success" | "error";
type ContinuationMode = "single" | "double";
export type LongVideoMedia = { filename: string; subfolder: string; type: "output"; outputDirectory?: string; size?: number; mtimeMs?: number };
type Media = LongVideoMedia;
export type LongVideoSegmentVersion = {
  id: string;
  number: number;
  prompt: string;
  mode: ContinuationMode;
  status: SegmentStatus;
  promptId?: string;
  frames?: number;
  actualSeconds?: number;
  media?: Media;
  error?: string;
  missingChecks?: number;
  latentChainId: string;
  latentClipIndex: number;
  createdAt: number;
};
export type LongVideoSegment = {
  index?: number;
  id: string;
  prompt: string;
  seconds: number;
  status: SegmentStatus;
  promptId?: string;
  frames?: number;
  actualSeconds?: number;
  lastFrameStored?: string;
  media?: Media;
  error?: string;
  missingChecks?: number;
  versions?: LongVideoSegmentVersion[];
  selectedVersionId?: string;
  draftPrompt?: string;
  draftMode?: ContinuationMode;
};
type Segment = LongVideoSegment;
type UploadedReference = { name: string; stored: string };
type ChainStatus = "draft" | "running" | "failed" | "assembling" | "success" | "partial";
export type LongVideoConfig = {
  resolution: "480p" | "720p" | "1080p" | "custom";
  ratio: "16:9" | "9:16" | "1:1" | "4:3" | "3:4";
  customWidth: number;
  customHeight: number;
  steps: number;
  seed: number;
  accelerationModel: AccelerationModel;
  sage: boolean;
  spectrum: boolean;
};
export type LongVideoProject = {
  id: string;
  chainId?: string;
  title: string;
  status: ChainStatus;
  segmentCount?: number;
  segments: Segment[];
  firstFrameStored?: string;
  references: UploadedReference[];
  assemblyPromptId?: string;
  assemblyChainId?: string;
  finalMedia?: Media;
  selectionDirty?: boolean;
  versionJob?: { segmentIndex: number; versionId: string; promptId: string; chainId: string };
  error?: string;
  config?: LongVideoConfig;
  createdAt?: number;
  updatedAt?: number;
  recovered?: boolean;
};
type Chain = LongVideoProject;

export type LongVideoRestoreRequest = {
  key: string;
  project: LongVideoProject;
  mode: "inspect" | "assemble";
};

type Props = {
  online: boolean;
  lowVram: boolean;
  motionContextAvailable: boolean;
  sageAvailable: boolean;
  spectrumAvailable: boolean;
  turboReady: boolean;
  lightx2v544Ready: boolean;
  lightx2v768Ready: boolean;
  restoreRequest?: LongVideoRestoreRequest | null;
  onRestoreHandled?: () => void;
};

const STORAGE_KEY = "prism-h3-long-video-v1";
const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MISSING_CONFIRMATION_LIMIT = 3;
const resolutions = ["480p", "720p", "1080p", "custom"] as const;
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4"] as const;
const accelerationOptions: Array<{ value: AccelerationModel; label: string }> = [
  { value: "none", label: "原生步数" },
  { value: "turbo4", label: "Turbo v4" },
  { value: "lightx2v-544p-v1", label: "LightX2V 8步 544p" },
  { value: "lightx2v-768p-v1", label: "LightX2V 4步 768p" },
];

function freshSegment(index: number): Segment {
  return { id: crypto.randomUUID(), prompt: `第${index}段：`, seconds: 6, status: "waiting", draftMode: "single" };
}

function selectedVersion(segment: Segment) {
  return segment.versions?.find((version) => version.id === segment.selectedVersionId)
    || segment.versions?.find((version) => version.status === "success")
    || segment.versions?.[0];
}

function upgradeProjectVersions(project: Chain): Chain {
  const chainId = project.chainId || project.id;
  return {
    ...project,
    id: chainId,
    segments: project.segments.map((segment, index) => {
      const versions = segment.versions?.length ? segment.versions : ((segment.media || segment.promptId || segment.status === "success") ? [{
        id: `${segment.id || `segment-${index + 1}`}-v1`,
        number: 1,
        prompt: segment.prompt || "",
        mode: "single" as const,
        status: segment.status,
        promptId: segment.promptId,
        frames: segment.frames,
        actualSeconds: segment.actualSeconds,
        media: segment.media,
        error: segment.error,
        latentChainId: chainId,
        latentClipIndex: index + 1,
        createdAt: project.createdAt || Date.now(),
      }] : []);
      const selected = versions.find((version) => version.id === segment.selectedVersionId) || versions.find((version) => version.status === "success") || versions[0];
      return {
        ...segment,
        id: segment.id || crypto.randomUUID(),
        index: index + 1,
        versions,
        selectedVersionId: selected?.id,
        draftPrompt: segment.draftPrompt ?? selected?.prompt ?? segment.prompt ?? "",
        draftMode: segment.draftMode === "double" ? "double" : "single",
      };
    }),
  };
}

function patchVersion(segment: Segment, versionId: string, patch: Partial<LongVideoSegmentVersion>) {
  return { ...segment, versions: (segment.versions || []).map((version) => version.id === versionId ? { ...version, ...patch } : version) };
}

function mediaUrl(media: Media) {
  const query = new URLSearchParams({ filename: media.filename, subfolder: media.subfolder || "", type: media.type || "output" });
  if (media.outputDirectory) query.set("root", media.outputDirectory);
  return `/api/media?${query.toString()}`;
}

function isRecoverableMissingError(message?: string) {
  return Boolean(message && (message.includes("未在队列或历史中") || message.includes("已不在队列或历史中")));
}

function imageError(file: File, label: string) {
  if (!(file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name))) return `${label}只支持 PNG、JPG、JPEG 或 WebP 图片`;
  if (file.size > MAX_IMAGE_BYTES) return `${label}不能超过50MB`;
  return "";
}

function ImageThumbnail({ file, alt }: { file: File; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img className="long-image-thumb" src={url} alt={alt} /> : null;
}

function SingleImageDropZone({ label, hint, file, compact = false, onChange, onError }: {
  label: string;
  hint: string;
  file: File | null;
  compact?: boolean;
  onChange: (file: File | null) => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  function accept(candidate: File | null) {
    if (!candidate) return;
    const message = imageError(candidate, label);
    if (message) return onError(message);
    onError("");
    onChange(candidate);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    accept(Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(item.name)) || null);
  }
  function openPicker(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    inputRef.current?.click();
  }
  return <div
    className={`long-image-drop ${compact ? "compact" : ""} ${file ? "has-file" : ""} ${dragActive ? "drop-active" : ""}`}
    role="button"
    tabIndex={0}
    aria-label={`${label}选择和拖放区`}
    onClick={() => inputRef.current?.click()}
    onKeyDown={openPicker}
    onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }}
    onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragActive(true); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false); }}
    onDrop={drop}
  >
    <input ref={inputRef} hidden type="file" accept={IMAGE_ACCEPT} onChange={(event) => { accept(event.target.files?.[0] || null); event.currentTarget.value = ""; }} />
    {file ? <>
      <ImageThumbnail file={file} alt={`${label}预览`} />
      <div><strong>{label}</strong><span>{file.name}</span><small>点击替换，或重新拖入图片</small></div>
      <button type="button" onClick={(event) => { event.stopPropagation(); onChange(null); }}>移除</button>
    </> : <>
      <span className="long-upload-symbol">＋</span>
      <div><strong>{label}</strong><span>{hint}</span><small>点击选择或直接拖入 · 最大50MB</small></div>
    </>}
  </div>;
}

function MultiImageDropZone({ items, onAdd, onError }: {
  items: Array<{ id: string; file: File }>;
  onAdd: (files: File[]) => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  function accept(candidates: File[]) {
    if (!candidates.length) return;
    const invalid = candidates.map((file) => imageError(file, "参考图")).find(Boolean);
    if (invalid) return onError(invalid);
    onError("");
    onAdd(candidates);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    accept(Array.from(event.dataTransfer.files).filter((item) => item.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(item.name)));
  }
  return <div
    className={`long-image-drop multi ${items.length ? "has-file" : ""} ${dragActive ? "drop-active" : ""}`}
    role="button"
    tabIndex={0}
    aria-label="人物和道具参考图多选及拖放区"
    onClick={() => inputRef.current?.click()}
    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inputRef.current?.click(); } }}
    onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }}
    onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragActive(true); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false); }}
    onDrop={drop}
  >
    <input ref={inputRef} hidden type="file" multiple accept={IMAGE_ACCEPT} onChange={(event) => { accept(Array.from(event.target.files || [])); event.currentTarget.value = ""; }} />
    <span className="long-upload-symbol">＋</span>
    <div><strong>人物/道具参考图（可多选）</strong><span>{items.length ? `已加入 ${items.length} 张，可在各段提示词输入 @ 调用` : "上传后在各段提示词输入 @ 调用"}</span><small>点击多选或直接拖入多张 · 单张最大50MB</small></div>
    {items.length > 0 && <div className="long-reference-preview-strip">{items.slice(0, 4).map((item) => <ImageThumbnail key={item.id} file={item.file} alt={`${item.file.name}预览`} />)}{items.length > 4 && <em>+{items.length - 4}</em>}</div>}
  </div>;
}

async function jsonRequest(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "请求失败");
  return result;
}

async function uploadImage(file: File) {
  const data = new FormData();
  data.append("file", file);
  data.append("kind", "image");
  return jsonRequest("/api/upload", { method: "POST", body: data }) as Promise<{ stored: string }>;
}

export default function LongVideoWorkbench({ online, lowVram, motionContextAvailable, sageAvailable, spectrumAvailable, turboReady, lightx2v544Ready, lightx2v768Ready, restoreRequest, onRestoreHandled }: Props) {
  const [title, setTitle] = useState("无缝长视频");
  const [segments, setSegments] = useState<Segment[]>(() => [freshSegment(1), freshSegment(2), freshSegment(3)]);
  const [resolution, setResolution] = useState<(typeof resolutions)[number]>("480p");
  const [ratio, setRatio] = useState<(typeof ratios)[number]>("16:9");
  const [customWidth, setCustomWidth] = useState(832);
  const [customHeight, setCustomHeight] = useState(480);
  const [steps, setSteps] = useState(20);
  const [seed, setSeed] = useState(123456789);
  const [accelerationModel, setAccelerationModel] = useState<AccelerationModel>("none");
  const [sage, setSage] = useState(false);
  const [spectrum, setSpectrum] = useState(true);
  const [firstFrame, setFirstFrame] = useState<File | null>(null);
  const [lastFrameFiles, setLastFrameFiles] = useState<Record<string, File>>({});
  const [referenceFiles, setReferenceFiles] = useState<Array<{ id: string; file: File }>>([]);
  const [referenceMention, setReferenceMention] = useState<{ segmentId: string; start: number; end: number; query: string } | null>(null);
  const [chain, setChain] = useState<Chain | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [previewTime, setPreviewTime] = useState(0);
  const advancingRef = useRef(false);
  const versionPollingRef = useRef(false);
  const finalVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") as { chain?: Chain; title?: string; resolution?: typeof resolution; ratio?: typeof ratio; steps?: number; seed?: number; accelerationModel?: AccelerationModel; sage?: boolean; spectrum?: boolean; segments?: Segment[] } | null;
        if (!saved) return;
        if (saved.chain) setChain(upgradeProjectVersions(saved.chain));
        if (saved.title) setTitle(saved.title);
        if (saved.resolution && resolutions.includes(saved.resolution)) setResolution(saved.resolution);
        if (saved.ratio && ratios.includes(saved.ratio)) setRatio(saved.ratio);
        if (saved.steps) setSteps(saved.steps);
        if (Number.isInteger(saved.seed)) setSeed(saved.seed!);
        if (saved.accelerationModel && accelerationOptions.some((item) => item.value === saved.accelerationModel)) setAccelerationModel(saved.accelerationModel);
        if (typeof saved.sage === "boolean") setSage(saved.sage && sageAvailable);
        if (typeof saved.spectrum === "boolean") setSpectrum(saved.spectrum);
        if (saved.segments?.length && !saved.chain) setSegments(saved.segments);
      } catch { localStorage.removeItem(STORAGE_KEY); }
      finally { setHydrated(true); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sageAvailable]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ chain, title, resolution, ratio, steps, seed, accelerationModel, sage, spectrum, segments }));
  }, [accelerationModel, chain, hydrated, ratio, resolution, sage, seed, segments, spectrum, steps, title]);

  useEffect(() => {
    if (!hydrated || !chain || !window.h3Desktop) return;
    const project = {
      ...chain,
      chainId: chain.id,
      segmentCount: chain.segmentCount || chain.segments.length,
      segments: chain.segments.map((segment, index) => ({ ...segment, index: index + 1 })),
      config: chain.config || { resolution, ratio, customWidth, customHeight, steps, seed, accelerationModel, sage, spectrum },
      createdAt: chain.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
    const timer = window.setTimeout(() => { void window.h3Desktop?.saveLongVideoProject(project).catch(() => undefined); }, 120);
    return () => window.clearTimeout(timer);
  }, [accelerationModel, chain, customHeight, customWidth, hydrated, ratio, resolution, sage, seed, spectrum, steps]);

  useEffect(() => {
    if (!hydrated || !restoreRequest) return;
    const timer = window.setTimeout(() => {
      const project = upgradeProjectVersions(restoreRequest.project);
      const restoredSegments = project.segments.map((segment, index) => ({ ...segment, id: segment.id || crypto.randomUUID(), index: index + 1 }));
      const firstIncomplete = restoredSegments.findIndex((segment) => segment.status !== "success" || !segment.media);
      const restored = restoreRequest.mode === "assemble"
        ? { ...project, id: project.chainId || project.id, status: "running" as const, assemblyPromptId: undefined, finalMedia: undefined, error: "", segments: restoredSegments.map((segment) => ({ ...segment, status: "success" as const, error: "" })) }
        : project.finalMedia
          ? { ...project, id: project.chainId || project.id, status: "success" as const, segments: restoredSegments }
          : { ...project, id: project.chainId || project.id, status: "failed" as const, error: "已从生成历史恢复，请确认后继续", segments: restoredSegments.map((segment, index) => index === firstIncomplete ? { ...segment, status: "error" as const, error: segment.promptId ? "已恢复该段记录，尚未确认是否仍在队列或历史中" : "已恢复未完成段，请确认后继续" } : segment) };
      setChain(restored);
      if (project.config) {
        setResolution(project.config.resolution);
        setRatio(project.config.ratio);
        setCustomWidth(project.config.customWidth);
        setCustomHeight(project.config.customHeight);
        setSteps(project.config.steps);
        setSeed(project.config.seed);
        setAccelerationModel(project.config.accelerationModel);
        setSage(project.config.sage && sageAvailable);
        setSpectrum(project.config.spectrum);
      }
      setTitle(project.title);
      setError("");
      onRestoreHandled?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hydrated, onRestoreHandled, restoreRequest, sageAvailable]);

  const activeChain = chain && chain.status !== "draft" ? chain : null;
  const blockedReason = !online
    ? "等待连接 ComfyUI"
    : !motionContextAvailable
      ? "后端未安装 Herrgotts H3 Infinite v1.2.1 续接节点"
      : "";
  const totalTargetSeconds = useMemo(() => segments.reduce((sum, item) => sum + item.seconds, 0), [segments]);
  function updateSegment(index: number, patch: Partial<Segment>) {
    setSegments((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  }

  function accelerationReady(model: AccelerationModel) {
    if (model === "turbo4") return turboReady;
    if (model === "lightx2v-544p-v1") return lightx2v544Ready;
    if (model === "lightx2v-768p-v1") return lightx2v768Ready;
    return true;
  }

  function applyAccelerationModel(model: AccelerationModel) {
    if (!accelerationReady(model)) return;
    setAccelerationModel(model);
    if (model !== "none") setSpectrum(false);
    if (model === "turbo4") setSteps(6);
    else if (model === "lightx2v-544p-v1") setSteps(8);
    else if (model === "lightx2v-768p-v1") setSteps(4);
    else setSteps(20);
  }

  function setSegmentCount(count: number) {
    const nextCount = Math.max(2, Math.min(8, count));
    setSegments((current) => Array.from({ length: nextCount }, (_, index) => current[index] || freshSegment(index + 1)));
  }

  function addReferenceFiles(files: File[]) {
    setReferenceFiles((current) => {
      const existing = new Set(current.map((item) => `${item.file.name}:${item.file.size}:${item.file.lastModified}`));
      const additions = files
        .filter((file) => !existing.has(`${file.name}:${file.size}:${file.lastModified}`))
        .map((file) => ({ id: crypto.randomUUID(), file }));
      return [...current, ...additions];
    });
  }

  function removeReferenceFile(index: number) {
    const mapping = referenceFiles.map((_, oldIndex) => oldIndex === index ? null : oldIndex < index ? oldIndex + 1 : oldIndex);
    setReferenceFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setSegments((current) => current.map((segment) => ({ ...segment, prompt: remapPictureReferences(segment.prompt, mapping) })));
    setReferenceMention(null);
  }

  async function startChain() {
    setError("");
    if (blockedReason) return setError(blockedReason);
    if (segments.some((item) => !item.prompt.trim())) return setError("每一段都需要填写独立完整的提示词");
    setBusy(true);
    try {
      for (const [index, segment] of segments.entries()) {
        try { compileSelectedPictureMentions(segment.prompt, referenceFiles.length); }
        catch (cause) { throw new Error(`第${index + 1}段：${cause instanceof Error ? cause.message : "参考图标签无效"}`); }
      }
      let firstFrameStored: string | undefined;
      if (firstFrame) firstFrameStored = (await uploadImage(firstFrame)).stored;
      const chainId = `hg-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const storedSegments: Segment[] = [];
      for (const [index, item] of segments.entries()) {
        const lastFrame = lastFrameFiles[item.id];
        const version: LongVideoSegmentVersion = {
          id: `${item.id}-v1`, number: 1, prompt: item.prompt, mode: "single", status: "waiting",
          latentChainId: chainId, latentClipIndex: index + 1, createdAt: Date.now(),
        };
        storedSegments.push({ ...item, lastFrameStored: lastFrame ? (await uploadImage(lastFrame)).stored : undefined, status: "waiting", promptId: undefined, media: undefined, error: undefined, versions: [version], selectedVersionId: version.id, draftPrompt: item.prompt, draftMode: "single" });
      }
      const uploadedReferences: UploadedReference[] = [];
      for (const item of referenceFiles) {
        const uploaded = await uploadImage(item.file);
        uploadedReferences.push({ name: item.file.name, stored: uploaded.stored });
      }
      setChain({
        id: chainId,
        chainId,
        title: title.trim() || "无缝长视频",
        status: "running",
        segmentCount: storedSegments.length,
        firstFrameStored,
        references: uploadedReferences,
        segments: storedSegments,
        config: { resolution, ratio, customWidth, customHeight, steps, seed, accelerationModel, sage: sage && sageAvailable, spectrum: accelerationModel === "none" && spectrum && spectrumAvailable },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "素材上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function advanceChain(current: Chain) {
    if (advancingRef.current || !["running", "assembling"].includes(current.status)) return;
    advancingRef.current = true;
    try {
      const frozen = current.config || { resolution, ratio, customWidth, customHeight, steps, seed, accelerationModel, sage, spectrum };
      if (current.status === "assembling") {
        if (!current.assemblyPromptId) return;
        const result = await jsonRequest(`/api/long-video/status?promptId=${encodeURIComponent(current.assemblyPromptId)}`);
        if (result.status === "error") throw new Error(result.error || "最终合并失败");
        if (["success", "missing"].includes(result.status)) {
          const recovered = result.media || await window.h3Desktop?.findLongVideoOutput(current.assemblyChainId || current.id);
          if (!recovered) {
            throw new Error(result.status === "success"
              ? "最终合并已经结束，但前端未找到成片。请到连接设置打开输出目录，检查当前任务的 video/long 文件夹；不要重新生成分段。"
              : "合并任务已不在队列或历史中，且当前任务目录没有找到最终成片。请先检查输出目录和日志；不要重新生成分段。");
          }
          setChain({ ...current, status: "success", finalMedia: recovered, selectionDirty: false });
        } else {
          setChain({ ...current });
        }
        return;
      }

      const index = current.segments.findIndex((item) => item.status !== "success");
      if (index < 0) {
        const result = await jsonRequest("/api/long-video/assemble", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chainId: current.id, title: current.title, videos: current.segments.map((item) => selectedVersion(item)?.media || item.media) }),
        });
        setChain({ ...current, status: "assembling", assemblyPromptId: result.promptId, assemblyChainId: current.id });
        return;
      }

      const segment = current.segments[index];
      if (segment.status === "queued" && segment.promptId) {
        const result = await jsonRequest(`/api/long-video/status?promptId=${encodeURIComponent(segment.promptId)}`);
        if (result.status === "error") throw new Error(result.error || `第${index + 1}段生成失败`);
        if (result.status === "missing") {
          const missingChecks = (segment.missingChecks || 0) + 1;
          if (missingChecks < MISSING_CONFIRMATION_LIMIT) {
            setChain({ ...current, segments: current.segments.map((item, itemIndex) => itemIndex === index ? { ...item, missingChecks } : item) });
            return;
          }
          throw new Error(`第${index + 1}段连续${MISSING_CONFIRMATION_LIMIT}次未在队列或历史中找到，请先检查现有输出和日志`);
        }
        const activeVersionId = segment.selectedVersionId || segment.versions?.[0]?.id;
        setChain(result.status === "success" && result.media
          ? { ...current, segments: current.segments.map((item, itemIndex) => itemIndex === index ? { ...patchVersion(item, activeVersionId || "", { status: "success", media: result.media, missingChecks: undefined }), status: "success", media: result.media, missingChecks: undefined } : item) }
          : { ...current, segments: current.segments.map((item, itemIndex) => itemIndex === index ? { ...item, missingChecks: undefined } : item) });
        return;
      }

      const selectedReferences = compileSelectedPictureMentions(segment.prompt, current.references.length);
      const result = await jsonRequest("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: current.firstFrameStored ? (segment.lastFrameStored ? "first-last" : "first") : "text",
          prompt: selectedReferences.prompt,
          resolution: frozen.resolution,
          customWidth: frozen.resolution === "custom" ? frozen.customWidth : undefined,
          customHeight: frozen.resolution === "custom" ? frozen.customHeight : undefined,
          aspectRatio: frozen.ratio,
          frameFit: "cover",
          seconds: segment.seconds,
          steps: frozen.steps,
          seed: frozen.seed + index,
          sage: frozen.sage && sageAvailable,
          spectrum: frozen.accelerationModel === "none" && frozen.spectrum && spectrumAvailable,
          accelerationModel: frozen.accelerationModel,
          turbo: frozen.accelerationModel === "turbo4",
          turboLowVram: lowVram && frozen.accelerationModel === "turbo4",
          rtxUpscale: false,
          cropDelivery: false,
          title: `${current.title}_S${String(index + 1).padStart(2, "0")}`,
          firstFrame: current.firstFrameStored,
          lastFrame: segment.lastFrameStored,
          referenceImages: selectedReferences.indexes.map((referenceIndex) => current.references[referenceIndex - 1].stored),
          confirmRisk: true,
          motionContext: { chainId: current.id, segmentIndex: index + 1, segmentCount: current.segments.length },
        }),
      });
      setChain({ ...current, segments: current.segments.map((item, itemIndex) => itemIndex === index
        ? { ...patchVersion(item, item.selectedVersionId || item.versions?.[0]?.id || "", { status: "queued", promptId: result.promptId, frames: result.frames, actualSeconds: result.actualSeconds, missingChecks: undefined }), status: "queued", promptId: result.promptId, frames: result.frames, actualSeconds: result.actualSeconds, missingChecks: undefined }
        : item) });
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "续接链执行失败";
      const failedIndex = current.segments.findIndex((item) => item.status !== "success");
      setChain({ ...current, status: "failed", error: detail, segments: current.segments.map((item, index) => index === failedIndex ? { ...patchVersion(item, item.selectedVersionId || item.versions?.[0]?.id || "", { status: "error", error: detail }), status: "error", error: detail } : item) });
    } finally {
      advancingRef.current = false;
    }
  }

  useEffect(() => {
    if (!activeChain || advancingRef.current) return;
    const timer = window.setTimeout(() => { void advanceChain(activeChain); }, 900);
    return () => window.clearTimeout(timer);
  // Chain changes are the state-machine trigger; configuration is intentionally frozen per run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChain]);

  async function retryFailed() {
    if (!chain || chain.status !== "failed") return;
    const failedIndex = chain.segments.findIndex((item) => item.status === "error");
    if (failedIndex < 0 && (chain.segments.length !== (chain.segmentCount || chain.segments.length) || chain.segments.some((item, index) => (item.index || index + 1) !== index + 1))) {
      setError("当前恢复记录缺少部分分段，不能直接重新合并；请保留现有视频并新建完整项目");
      return;
    }
    const failedSegment = failedIndex >= 0 ? chain.segments[failedIndex] : null;
    const canRecoverExisting = Boolean(failedSegment?.promptId && isRecoverableMissingError(failedSegment.error));
    if (!canRecoverExisting) {
      setChain({ ...chain, status: "running", assemblyPromptId: undefined, error: "", segments: chain.segments.map((item) => item.status === "error" ? { ...patchVersion(item, item.selectedVersionId || item.versions?.[0]?.id || "", { status: "waiting", promptId: undefined, error: "", missingChecks: undefined }), status: "waiting", promptId: undefined, error: "", missingChecks: undefined } : item) });
      return;
    }
    setBusy(true);
    try {
      const result = await jsonRequest(`/api/long-video/status?promptId=${encodeURIComponent(failedSegment!.promptId!)}`);
      if (result.status === "success" && result.media) {
        setChain({ ...chain, status: "running", error: "", segments: chain.segments.map((item, index) => index === failedIndex ? { ...patchVersion(item, item.selectedVersionId || item.versions?.[0]?.id || "", { status: "success", media: result.media, error: "", missingChecks: undefined }), status: "success", media: result.media, error: "", missingChecks: undefined } : item) });
      } else if (result.status === "running") {
        setChain({ ...chain, status: "running", error: "", segments: chain.segments.map((item, index) => index === failedIndex ? { ...patchVersion(item, item.selectedVersionId || item.versions?.[0]?.id || "", { status: "queued", error: "", missingChecks: undefined }), status: "queued", error: "", missingChecks: undefined } : item) });
      } else {
        const detail = result.status === "error" ? result.error || `第${failedIndex + 1}段生成失败` : `第${failedIndex + 1}段仍未找到任务记录；已保留现有片段和参数，请检查输出和日志`;
        setChain({ ...chain, error: detail, segments: chain.segments.map((item, index) => index === failedIndex ? { ...item, error: detail } : item) });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "检查已有片段失败");
    } finally {
      setBusy(false);
    }
  }

  async function submitSegmentVersion(segmentIndex: number) {
    if (!chain || !window.h3Desktop?.prepareLongVideoSegmentVersion || chain.versionJob) return;
    const segment = chain.segments[segmentIndex];
    const prompt = (segment.draftPrompt ?? selectedVersion(segment)?.prompt ?? segment.prompt).trim();
    const mode: ContinuationMode = segment.draftMode === "double" ? "double" : "single";
    const next = chain.segments[segmentIndex + 1] ? selectedVersion(chain.segments[segmentIndex + 1]) : undefined;
    if (!prompt) return setError(`S${String(segmentIndex + 1).padStart(2, "0")} 的提示词不能为空`);
    if (mode === "double" && !next?.media) return setError("双向模式需要下一段已有可用版本");
    const previousVersions = chain.segments.slice(0, segmentIndex).map((item, index) => {
      const version = selectedVersion(item);
      if (!version || version.status !== "success") throw new Error(`请先为 S${String(index + 1).padStart(2, "0")} 选择可用版本`);
      return { chainId: version.latentChainId || chain.id, clipIndex: version.latentClipIndex || index + 1 };
    });
    const number = Math.max(0, ...(segment.versions || []).map((version) => version.number)) + 1;
    const versionId = crypto.randomUUID();
    const targetChainId = `${chain.id.slice(0, 40)}-s${String(segmentIndex + 1).padStart(2, "0")}-v${number}-${versionId.slice(0, 6)}`;
    setBusy(true);
    setError("");
    try {
      const prepared = await window.h3Desktop.prepareLongVideoSegmentVersion({
        projectChainId: chain.id,
        targetChainId,
        segmentIndex: segmentIndex + 1,
        mode,
        previousVersions,
        ...(mode === "double" && next?.media ? { nextMedia: next.media } : {}),
      });
      const frozen = chain.config || { resolution, ratio, customWidth, customHeight, steps, seed, accelerationModel, sage, spectrum };
      const selectedReferences = compileSelectedPictureMentions(prompt, chain.references.length);
      const versionSeed = (frozen.seed + segmentIndex + (number - 1) * 1_000_003) >>> 0;
      const result = await jsonRequest("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: chain.firstFrameStored ? (prepared.lastFrameStored ? "first-last" : "first") : "text",
          prompt: selectedReferences.prompt,
          resolution: frozen.resolution,
          customWidth: frozen.resolution === "custom" ? frozen.customWidth : undefined,
          customHeight: frozen.resolution === "custom" ? frozen.customHeight : undefined,
          aspectRatio: frozen.ratio,
          frameFit: "cover",
          seconds: segment.seconds,
          steps: frozen.steps,
          seed: versionSeed,
          sage: frozen.sage && sageAvailable,
          spectrum: frozen.accelerationModel === "none" && frozen.spectrum && spectrumAvailable,
          accelerationModel: frozen.accelerationModel,
          turbo: frozen.accelerationModel === "turbo4",
          turboLowVram: lowVram && frozen.accelerationModel === "turbo4",
          rtxUpscale: false,
          cropDelivery: false,
          title: `${chain.title}_S${String(segmentIndex + 1).padStart(2, "0")}_V${number}`,
          firstFrame: chain.firstFrameStored,
          lastFrame: prepared.lastFrameStored,
          referenceImages: selectedReferences.indexes.map((referenceIndex) => chain.references[referenceIndex - 1].stored),
          confirmRisk: true,
          motionContext: { chainId: prepared.chainId, segmentIndex: segmentIndex + 1, segmentCount: chain.segments.length },
        }),
      });
      const version: LongVideoSegmentVersion = {
        id: versionId,
        number,
        prompt,
        mode,
        status: "queued",
        promptId: result.promptId,
        frames: result.frames,
        actualSeconds: result.actualSeconds,
        latentChainId: prepared.chainId,
        latentClipIndex: segmentIndex + 1,
        createdAt: Date.now(),
      };
      setChain({ ...chain, segments: chain.segments.map((item, index) => index === segmentIndex ? { ...item, versions: [...(item.versions || []), version] } : item), versionJob: { segmentIndex, versionId, promptId: result.promptId, chainId: prepared.chainId } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "新版本生成提交失败");
    } finally {
      setBusy(false);
    }
  }

  async function pollVersionJob(current: Chain) {
    if (!current.versionJob || versionPollingRef.current) return;
    versionPollingRef.current = true;
    const { segmentIndex, versionId, promptId } = current.versionJob;
    try {
      const result = await jsonRequest(`/api/long-video/status?promptId=${encodeURIComponent(promptId)}`);
      const segment = current.segments[segmentIndex];
      const version = segment?.versions?.find((item) => item.id === versionId);
      if (!segment || !version) throw new Error("当前版本记录已不存在");
      if (result.status === "error") throw new Error(result.error || `S${String(segmentIndex + 1).padStart(2, "0")} V${version.number} 生成失败`);
      if (result.status === "missing") {
        const missingChecks = (version.missingChecks || 0) + 1;
        if (missingChecks >= MISSING_CONFIRMATION_LIMIT) throw new Error(`S${String(segmentIndex + 1).padStart(2, "0")} V${version.number} 连续${MISSING_CONFIRMATION_LIMIT}次未找到任务记录`);
        setChain({ ...current, segments: current.segments.map((item, index) => index === segmentIndex ? patchVersion(item, versionId, { missingChecks }) : item) });
        return;
      }
      if (result.status === "success" && result.media) {
        setChain({ ...current, segments: current.segments.map((item, index) => index === segmentIndex ? patchVersion(item, versionId, { status: "success", media: result.media, missingChecks: undefined }) : item), versionJob: undefined });
      } else {
        setChain({ ...current, segments: current.segments.map((item, index) => index === segmentIndex ? patchVersion(item, versionId, { missingChecks: undefined }) : item) });
      }
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "新版本生成失败";
      setChain({ ...current, segments: current.segments.map((item, index) => index === segmentIndex ? patchVersion(item, versionId, { status: "error", error: detail }) : item), versionJob: undefined });
      setError(detail);
    } finally {
      versionPollingRef.current = false;
    }
  }

  useEffect(() => {
    if (!activeChain?.versionJob || versionPollingRef.current) return;
    const timer = window.setTimeout(() => { void pollVersionJob(activeChain); }, 900);
    return () => window.clearTimeout(timer);
  // Version jobs are persisted inside the chain and poll independently from the initial serial run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChain?.versionJob, activeChain?.segments]);

  function chooseSegmentVersion(segmentIndex: number, versionId: string) {
    if (!chain) return;
    const segment = chain.segments[segmentIndex];
    const version = segment.versions?.find((item) => item.id === versionId);
    if (!version || version.status !== "success" || !version.media) return;
    setChain({
      ...chain,
      selectionDirty: true,
      segments: chain.segments.map((item, index) => index === segmentIndex ? {
        ...item,
        selectedVersionId: version.id,
        prompt: version.prompt,
        promptId: version.promptId,
        frames: version.frames,
        actualSeconds: version.actualSeconds,
        media: version.media,
        draftPrompt: version.prompt,
        status: "success",
        error: "",
      } : item),
    });
  }

  async function mergeSelectedVersions() {
    if (!chain || chain.versionJob || !window.h3Desktop?.prepareLongVideoAssemblyVersion) return;
    const chosen = chain.segments.map((segment, index) => {
      const version = selectedVersion(segment);
      if (!version || version.status !== "success" || !version.media) throw new Error(`S${String(index + 1).padStart(2, "0")} 尚未选择可用版本`);
      return version;
    });
    const targetChainId = `${chain.id.slice(0, 44)}-mix-${crypto.randomUUID().slice(0, 8)}`;
    setBusy(true);
    setError("");
    try {
      const prepared = await window.h3Desktop.prepareLongVideoAssemblyVersion({
        projectChainId: chain.id,
        targetChainId,
        versions: chosen.map((version) => ({ chainId: version.latentChainId || chain.id, clipIndex: version.latentClipIndex })),
      });
      const result = await jsonRequest("/api/long-video/assemble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chainId: prepared.chainId, title: chain.title, videos: chosen.map((version) => version.media) }),
      });
      setChain({ ...chain, status: "assembling", assemblyPromptId: result.promptId, assemblyChainId: prepared.chainId, error: "" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "所选版本合并失败");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let frame = 0;
    const update = () => {
      const video = finalVideoRef.current;
      if (video) {
        setPreviewTime(video.currentTime || 0);
        if (Number.isFinite(video.duration)) setPreviewDuration(video.duration);
      }
      frame = window.requestAnimationFrame(update);
    };
    frame = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(frame);
  }, [activeChain?.finalMedia?.filename]);

  function resetDraft() {
    setChain(null);
    setError("");
    localStorage.removeItem(STORAGE_KEY);
  }

  function updateSegmentPrompt(index: number, value: string, cursor: number) {
    updateSegment(index, { prompt: value });
    const mention = findReferenceMention(value, cursor);
    setReferenceMention(mention ? { ...mention, segmentId: segments[index].id } : null);
  }

  function insertSegmentReference(index: number, referenceIndex: number) {
    const segment = segments[index];
    if (!referenceMention || referenceMention.segmentId !== segment.id) return;
    const token = `@图片${referenceIndex + 1}`;
    const next = `${segment.prompt.slice(0, referenceMention.start)}${token}${segment.prompt.slice(referenceMention.end)}`;
    updateSegment(index, { prompt: next });
    setReferenceMention(null);
  }

  function updateActiveSegment(index: number, patch: Partial<Segment>) {
    if (!chain) return;
    setChain({ ...chain, segments: chain.segments.map((segment, segmentIndex) => segmentIndex === index ? { ...segment, ...patch } : segment) });
  }

  const selectedDurations = activeChain?.segments.map((segment) => selectedVersion(segment)?.actualSeconds || segment.actualSeconds || segment.seconds || 1) || [];
  const selectedDurationTotal = selectedDurations.reduce((sum, duration) => sum + duration, 0) || 1;
  const segmentStarts = selectedDurations.map((_, index) => selectedDurations.slice(0, index).reduce((sum, duration) => sum + duration, 0));
  const currentPlanTime = previewDuration > 0 ? previewTime / previewDuration * selectedDurationTotal : 0;
  const previewSegmentMatch = selectedDurations.findIndex((duration, index) => currentPlanTime < segmentStarts[index] + duration);
  const currentPreviewSegment = previewSegmentMatch >= 0 ? previewSegmentMatch : Math.max(0, selectedDurations.length - 1);
  const hasCompleteSegmentSet = Boolean(activeChain?.segments.length)
    && activeChain!.segments.length === (activeChain!.segmentCount || activeChain!.segments.length)
    && activeChain!.segments.every((segment, index) => (segment.index || index + 1) === index + 1);
  const selectedVersionsReady = hasCompleteSegmentSet && activeChain!.segments.every((segment) => {
    const version = selectedVersion(segment);
    return version?.status === "success" && Boolean(version.media);
  });
  function seekToSegment(index: number) {
    const video = finalVideoRef.current;
    if (video && previewDuration > 0) video.currentTime = segmentStarts[index] / selectedDurationTotal * previewDuration;
    document.getElementById(`long-segment-card-${index + 1}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return <div className="long-video-workspace">
    <section className="long-video-panel">
      <div className="section-heading"><div><span className="eyebrow">Herrgotts H3 Infinite v1.2.1</span><h2>无缝长视频导演台</h2><p>按提示词直接生成并用AV潜空间续接；首帧、尾帧和人物/道具图片均可按需添加为参考。</p></div><span className="fixed-badge">2–8 段 · 24 FPS</span></div>
      {blockedReason && <div className="long-alert">{blockedReason}</div>}
      {lowVram && <div className="long-alert">8GB轻量档已开放长视频实验入口。建议先用480P、2段和已安装的低显存路线验证；显存不足或失败后会停止，不会自动重试。</div>}
      {!activeChain ? <>
        <div className="long-config-grid">
          <label><span>项目名称</span><input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={48} /></label>
          <label><span>片段数量</span><select value={segments.length} onChange={(event) => setSegmentCount(Number(event.target.value))}>{[2,3,4,5,6,7,8].map((count) => <option key={count}>{count}</option>)}</select></label>
          <label><span>分辨率</span><select value={resolution} onChange={(event) => setResolution(event.target.value as typeof resolution)}>{resolutions.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label><span>画幅</span><select value={ratio} onChange={(event) => setRatio(event.target.value as typeof ratio)}>{ratios.map((item) => <option key={item}>{item}</option>)}</select></label>
          {resolution === "custom" && <><label><span>宽度</span><input type="number" value={customWidth} onChange={(event) => setCustomWidth(Number(event.target.value))} /></label><label><span>高度</span><input type="number" value={customHeight} onChange={(event) => setCustomHeight(Number(event.target.value))} /></label></>}
          <label><span>续接路线</span><select value={accelerationModel} onChange={(event) => applyAccelerationModel(event.target.value as AccelerationModel)}>{accelerationOptions.map((item) => <option key={item.value} value={item.value} disabled={!accelerationReady(item.value)}>{item.label}{accelerationReady(item.value) ? "" : "（未安装）"}</option>)}</select></label>
          <label><span>采样步数</span><input type="number" min={4} max={30} value={steps} onChange={(event) => setSteps(Math.max(4, Math.min(30, Number(event.target.value))))} /></label>
          <label><span>基础 Seed</span><input type="number" min={0} value={seed} onChange={(event) => setSeed(Number(event.target.value))} /></label>
          <label className="long-check"><input type="checkbox" checked={sage} disabled={!sageAvailable} onChange={(event) => setSage(event.target.checked)} /><span>SageAttention{sageAvailable ? "" : "（未安装）"}</span></label>
          <label className="long-check"><input type="checkbox" checked={spectrum && accelerationModel === "none"} disabled={!spectrumAvailable || accelerationModel !== "none"} onChange={(event) => setSpectrum(event.target.checked)} /><span>Spectrum{spectrumAvailable ? (accelerationModel === "none" ? "" : "（仅原生路线）") : "（未安装）"}</span></label>
        </div>
        <details className="long-prompt-guide">
          <summary>提示词怎么写？查看四段中文示例</summary>
          <div className="long-prompt-guide-body">
            <p><strong>每一段都要填写一份独立完整的提示词。</strong>重新写清本段的人物、场景、动作、镜头、声音和结束状态，不要只写“继续上一段”。</p>
            <ol>
              <li>每段只安排一个主要事件，并在结尾形成明确可见的结果。</li>
              <li>重复写明当前在场人物、服装、道具归属和场景位置，减少跨段漂移。</li>
              <li>每段只注入该段提示词通过 @图片编号 明确调用的参考图；未调用的图片不会进入该段。</li>
            </ol>
            <div className="long-prompt-storyline"><span>S01 陨石撞击，温室断电</span><span>S02 能源模块烧毁，门外敲击</span><span>S03 顾航进入，交出能源核心</span><span>S04 恢复能源，幼苗苏醒</span></div>
            <button type="button" onClick={() => window.h3Desktop?.openLongVideoPromptGuide()}>打开“四段月面温室”中文提示词示例</button>
          </div>
        </details>
        <div className="long-assets">
          <SingleImageDropZone label="首帧参考（可选）" hint="用于参考人物、服装和开场画面" file={firstFrame} onChange={setFirstFrame} onError={setError} />
          <MultiImageDropZone items={referenceFiles} onAdd={addReferenceFiles} onError={setError} />
        </div>
        {referenceFiles.length > 0 && <div className="long-reference-list">{referenceFiles.map((item, index) => <div key={item.id}><ImageThumbnail file={item.file} alt={`${item.file.name}预览`} /><strong>@图片{index + 1} · {item.file.name}</strong><button type="button" onClick={() => removeReferenceFile(index)}>删除</button></div>)}</div>}
        <div className="long-segment-list">{segments.map((segment, index) => <article key={segment.id}>
          <header><strong>S{String(index + 1).padStart(2, "0")}</strong><label>交付时长 <input type="number" min={1} max={15} value={segment.seconds} onChange={(event) => updateSegment(index, { seconds: Math.max(1, Math.min(15, Number(event.target.value))) })} /> 秒</label></header>
          <textarea value={segment.prompt} onChange={(event) => updateSegmentPrompt(index, event.target.value, event.target.selectionStart)} onClick={(event) => updateSegmentPrompt(index, event.currentTarget.value, event.currentTarget.selectionStart)} rows={5} placeholder="本段独立完整提示词：输入 @ 调用本段需要的人物/道具参考图…" />
          {referenceMention?.segmentId === segment.id && referenceFiles.length > 0 && <div className="picture-mention-menu long-picture-mention"><div className="picture-mention-heading"><strong>选择本段参考图</strong><span>只注入明确调用的图片</span></div>{referenceFiles.filter((item, referenceIndex) => !referenceMention.query || `图片${referenceIndex + 1}${item.file.name}`.toLowerCase().includes(referenceMention.query.toLowerCase())).map((item) => { const referenceIndex = referenceFiles.indexOf(item); return <button type="button" key={item.id} onMouseDown={(event) => event.preventDefault()} onClick={() => insertSegmentReference(index, referenceIndex)}><ImageThumbnail file={item.file} alt={`参考图${referenceIndex + 1}`} /><span><strong>@图片{referenceIndex + 1}</strong><small>{item.file.name}</small></span></button>; })}</div>}
          <SingleImageDropZone compact label="尾帧参考（可选）" hint="用于参考本段结束画面" file={lastFrameFiles[segment.id] || null} onError={setError} onChange={(file) => setLastFrameFiles((current) => { const next = { ...current }; if (file) next[segment.id] = file; else delete next[segment.id]; return next; })} />
          <small>可直接留空；下一段会从本段实际生成的AV潜空间和上下文继续。</small>
        </article>)}</div>
        {error && <div className="long-alert error">{error}</div>}
        <button className="generate-button" type="button" disabled={Boolean(blockedReason) || busy} onClick={startChain}>{busy ? "正在固化素材…" : `一键生成约 ${totalTargetSeconds} 秒长视频`}</button>
      </> : <>
        <div className="long-chain-head"><div><strong>{activeChain.title}</strong><span>{activeChain.id}</span></div><em>{activeChain.status === "success" ? "已完成" : activeChain.status === "failed" ? "已停链" : activeChain.status === "assembling" ? "正在合并" : "顺序执行中"}</em></div>
        {activeChain.finalMedia && <div className="long-final">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video ref={finalVideoRef} controls preload="metadata" src={mediaUrl(activeChain.finalMedia)} />
          <div className="long-seam-timeline" aria-label="长视频分段衔接点">
            <div className="long-seam-track">
              <div className="long-seam-progress" style={{ width: `${previewDuration > 0 ? Math.min(100, previewTime / previewDuration * 100) : 0}%` }} />
              {segmentStarts.slice(1).map((start, markerIndex) => <button key={markerIndex} type="button" className="long-seam-marker" style={{ left: `${start / selectedDurationTotal * 100}%` }} title={`跳到 S${String(markerIndex + 2).padStart(2, "0")} 衔接点`} onClick={() => seekToSegment(markerIndex + 1)}><span /></button>)}
            </div>
            <div className="long-seam-labels">{activeChain.segments.map((segment, index) => {
              const version = selectedVersion(segment);
              return <button type="button" key={segment.id} className={currentPreviewSegment === index ? "active" : ""} onClick={() => seekToSegment(index)}><strong>S{String(segment.index || index + 1).padStart(2, "0")}</strong><span>V{version?.number || 1}</span></button>;
            })}</div>
          </div>
          {activeChain.selectionDirty && <div className="long-selection-note">已切换分段版本；上方仍是上一次合成结果，点击底部“合并所选版本”后更新。</div>}
          <a className="generate-button" href={mediaUrl(activeChain.finalMedia)} download>下载当前长视频</a>
        </div>}
        <div className="long-version-grid">{activeChain.segments.map((segment, index) => {
          const current = selectedVersion(segment);
          const versions = [...(segment.versions || [])].sort((left, right) => left.number - right.number);
          const versionJob = activeChain.versionJob?.segmentIndex === index ? versions.find((version) => version.id === activeChain.versionJob?.versionId) : undefined;
          const initialRunning = activeChain.status === "running" || activeChain.status === "failed";
          const doubleAvailable = index < activeChain.segments.length - 1 && Boolean(selectedVersion(activeChain.segments[index + 1])?.media);
          return <article id={`long-segment-card-${index + 1}`} className={currentPreviewSegment === index ? "active" : ""} key={segment.id}>
            <header><div><strong>S{String(segment.index || index + 1).padStart(2, "0")}</strong><span>{current?.media ? `当前 V${current.number} · ${(current.actualSeconds || segment.actualSeconds || segment.seconds).toFixed(2)}秒` : segment.status === "queued" ? "生成/排队中" : segment.status === "error" ? "生成失败" : "等待生成"}</span></div>{current?.media && <a href={mediaUrl(current.media)} download>下载本段</a>}</header>
            <div className="long-version-preview">{current?.media ? <>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video controls preload="metadata" src={mediaUrl(current.media)} />
            </> : <div className={`long-version-placeholder ${segment.status}`}><strong>{segment.status === "queued" ? "正在生成" : segment.status === "error" ? "未完成" : "等待前段通过"}</strong><span>{segment.error || "完成后可在这里查看并生成新版本"}</span></div>}</div>
            {versions.length > 0 && <details className="long-version-picker">
              <summary>切换版本 <span>当前 V{current?.number || 1} · 共 {versions.length} 版</span></summary>
              <div>{versions.map((version) => <button type="button" key={version.id} className={current?.id === version.id ? "active" : ""} disabled={version.status !== "success" || !version.media} onClick={() => chooseSegmentVersion(index, version.id)}><strong>V{version.number}</strong><span>{version.mode === "double" ? "双向" : "单向"}</span><em>{version.status === "success" ? "可用" : version.status === "queued" ? "生成中" : version.status === "error" ? "失败" : "等待"}</em></button>)}</div>
            </details>}
            {current?.media && <details className="long-prompt-editor">
              <summary>查看和修改提示词</summary>
              <div className="long-prompt-editor-body">
                <textarea rows={6} value={segment.draftPrompt ?? current.prompt} onChange={(event) => updateActiveSegment(index, { draftPrompt: event.target.value })} />
                <div className="long-continuation-mode" role="group" aria-label="续接参考方向">
                  <button type="button" className={segment.draftMode !== "double" ? "active" : ""} onClick={() => updateActiveSegment(index, { draftMode: "single" })}><strong>单向</strong><span>只参考前面已选片段</span></button>
                  <button type="button" className={segment.draftMode === "double" ? "active" : ""} disabled={!doubleAvailable} title={doubleAvailable ? "同时参考前后片段" : "需要下一段已有可用版本"} onClick={() => updateActiveSegment(index, { draftMode: "double" })}><strong>双向</strong><span>同时参考前后片段</span></button>
                </div>
                <button className="generate-button" type="button" disabled={busy || initialRunning || Boolean(activeChain.versionJob)} onClick={() => void submitSegmentVersion(index)}>{versionJob ? `正在生成 V${versionJob.number}…` : "生成新版本"}</button>
              </div>
            </details>}
          </article>;
        })}</div>
        {activeChain.error && <div className="long-alert error">{activeChain.error}</div>}
        {error && <div className="long-alert error">{error}</div>}
        <div className="long-actions">
          {activeChain.status === "failed" && <button className="generate-button" type="button" disabled={busy || (!hasCompleteSegmentSet && !activeChain.segments.some((item) => item.status === "error"))} onClick={() => void retryFailed()}>{busy ? "正在检查…" : activeChain.segments.some((item) => item.status === "error" && item.promptId && isRecoverableMissingError(item.error)) ? "检查结果并继续" : hasCompleteSegmentSet && activeChain.segments.every((item) => item.status === "success") ? "重新提交合并" : activeChain.segments.some((item) => item.status === "error") ? "仅重试当前失败段" : "分段记录不完整"}</button>}
          {selectedVersionsReady && <button className="generate-button" type="button" disabled={busy || Boolean(activeChain.versionJob) || activeChain.status === "assembling" || activeChain.status === "running"} onClick={() => void mergeSelectedVersions()}>{activeChain.status === "assembling" ? "正在合并所选版本…" : "合并所选版本"}</button>}
          <button className="text-button" type="button" onClick={resetDraft}>{activeChain.status === "success" ? "新建长视频" : "退出并新建"}</button>
        </div>
      </>}
    </section>
  </div>;
}

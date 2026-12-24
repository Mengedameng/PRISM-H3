"use client";

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { planDigitalHumanIndependentTransitionShots, planDigitalHumanMusic, planDigitalHumanTransitionCutaways, type DigitalHumanAcceleration, type DigitalHumanIndependentSingingAudio, type DigitalHumanIndependentShotRole, type DigitalHumanKind, type DigitalHumanPlan, type DigitalHumanSpeechSource, type DigitalHumanTransitionPolicy, type DigitalHumanVocalSilence, type DigitalHumanVisualMode } from "@/lib/h3-digital-human";
import type { AspectRatioKey, ResolutionKey } from "@/lib/h3-workflow";

type PhaseStatus = "waiting" | "queued" | "processing" | "success" | "failed";
type Phase = { status: PhaseStatus; promptId?: string; error?: string };
type Segment = Phase & { index: number; direction: string; role?: DigitalHumanIndependentShotRole; sourceStartSeconds?: number; sourceEndSeconds?: number; sourceStartFrame?: number; sourceEndFrame?: number; deliveryFrames?: number; sampleFrames?: number; preview?: Phase; reviewMedia?: OutputMedia; reviewStartSeconds?: number; reviewSeconds?: number; reviewStatus?: "passed" | "lip-sync-issue" };
type OutputMedia = { filename: string; subfolder: string; type: "output"; outputDirectory?: string; size?: number; mtimeMs?: number };
type AudioToolMedia = OutputMedia & { role: "mix" | "vocals" | "accompaniment" };
type ToolAudioSelection = { sourceAsset: string; conditioningAsset?: string; sourceSeconds: number; filename: string };
type Task = {
  id: string; kind: DigitalHumanKind; speechSource: DigitalHumanSpeechSource; visualMode: DigitalHumanVisualMode; title: string;
  firstFrame?: string; characterImage?: string; sceneImage?: string; characterDescription: string; sceneDescription: string;
  conditioningAudio?: string; sourceAudioAsset?: string; sourceSeconds: number; singingConditioningAudio?: DigitalHumanIndependentSingingAudio[];
  transitionPolicy: DigitalHumanTransitionPolicy; vocalSilences: DigitalHumanVocalSilence[];
  resolution: ResolutionKey; aspectRatio: AspectRatioKey; customWidth?: number; customHeight?: number; steps: number;
  accelerationModel: DigitalHumanAcceleration; sage: boolean; spectrum: boolean; turboLowVram: boolean; seed: number;
  qualityMode: boolean; autoRun: boolean; qualityRun?: Phase; transitionRun?: Phase; preroll: Phase; segments: Segment[]; assembly?: Phase; finalMedia?: OutputMedia; finalSeconds?: number; createdAt: string; updatedAt: string;
};
type Props = { online: boolean; lowVram: boolean; ready: boolean; audioReady: boolean; audioMediaReady: boolean; audioReason: string; audioMediaReason: string; sageAvailable: boolean; spectrumAvailable: boolean; turboReady: boolean };

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init); const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "请求失败"); return result;
}
async function upload(file: File, kind: "image" | "audio") {
  const body = new FormData(); body.append("file", file); body.append("kind", kind);
  return requestJson("/api/upload", { method: "POST", body }) as Promise<{ stored: string }>;
}
function mediaUrl(media: OutputMedia) {
  const query = new URLSearchParams({ filename: media.filename, subfolder: media.subfolder, type: media.type });
  if (media.outputDirectory) query.set("root", media.outputDirectory);
  return `/api/media?${query.toString()}`;
}
function audioDuration(file: File) {
  return new Promise<number>((resolve, reject) => { const audio = document.createElement("audio"); const url = URL.createObjectURL(file); audio.preload = "metadata";
    audio.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(audio.duration); }; audio.onerror = () => { URL.revokeObjectURL(url); reject(new Error("无法读取音频时长")); }; audio.src = url; });
}
function clampAudioTime(value: number, minimum: number, maximum: number) { return Math.min(maximum, Math.max(minimum, value)); }
function formatAudioTime(value: number) {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0; const minutes = Math.floor(safe / 60); const seconds = safe - minutes * 60;
  return `${minutes}:${seconds.toFixed(2).padStart(5, "0")}`;
}
function AudioTrimEditor({ file, duration, start, end, onStartChange, onEndChange }: { file: File; duration: number; start: number; end: number; onStartChange: (value: number) => void; onEndChange: (value: number) => void }) {
  const [url, setUrl] = useState(""); const [current, setCurrent] = useState(start); const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null); const timelineRef = useRef<HTMLDivElement | null>(null); const draggingRef = useRef<"start" | "end" | null>(null);
  useEffect(() => { const next = URL.createObjectURL(file); setUrl(next); setCurrent(start); return () => URL.revokeObjectURL(next); }, [file]);
  useEffect(() => { const audio = audioRef.current; if (!audio || (audio.currentTime >= start && audio.currentTime <= end)) return; audio.currentTime = start; setCurrent(start); }, [start, end]);

  function timeFromPointer(clientX: number) { const box = timelineRef.current?.getBoundingClientRect(); return box ? clampAudioTime(((clientX - box.left) / box.width) * duration, 0, duration) : start; }
  function moveBoundary(kind: "start" | "end", value: number) {
    if (kind === "start") onStartChange(clampAudioTime(value, 0, Math.max(0, end - 0.25)));
    else onEndChange(clampAudioTime(value, Math.min(duration, start + 0.25), duration));
  }
  function beginDrag(kind: "start" | "end", event: ReactPointerEvent<HTMLDivElement>) { event.preventDefault(); event.stopPropagation(); draggingRef.current = kind; event.currentTarget.setPointerCapture(event.pointerId); moveBoundary(kind, timeFromPointer(event.clientX)); }
  function drag(event: ReactPointerEvent<HTMLDivElement>) { if (draggingRef.current) moveBoundary(draggingRef.current, timeFromPointer(event.clientX)); }
  function finishDrag() { draggingRef.current = null; }
  function nudge(kind: "start" | "end", event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return; event.preventDefault(); moveBoundary(kind, (kind === "start" ? start : end) + (event.key === "ArrowRight" ? 0.1 : -0.1));
  }
  async function togglePlayback() {
    const audio = audioRef.current; if (!audio) return;
    if (!audio.paused) { audio.pause(); return; }
    if (audio.currentTime < start || audio.currentTime >= end - 0.02) { audio.currentTime = start; setCurrent(start); }
    await audio.play();
  }
  function seek(value: number) { const audio = audioRef.current; if (!audio) return; audio.currentTime = clampAudioTime(value, 0, duration); setCurrent(audio.currentTime); }
  const startPercent = duration ? (start / duration) * 100 : 0; const endPercent = duration ? (end / duration) * 100 : 100; const currentPercent = duration ? (current / duration) * 100 : 0;
  return <div className="audio-trim-editor">
    <audio ref={audioRef} src={url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onLoadedMetadata={() => seek(start)} onTimeUpdate={(event) => { const audio = event.currentTarget; if (audio.currentTime >= end) { audio.pause(); audio.currentTime = end; setCurrent(end); } else setCurrent(audio.currentTime); }} />
    <div className="audio-trim-transport"><button type="button" onClick={() => void togglePlayback()}>{playing ? "暂停" : "播放选中片段"}</button><span>{formatAudioTime(current)} / {formatAudioTime(duration)}</span><strong>选中 {formatAudioTime(end - start)}</strong></div>
    <div className="audio-trim-timeline" ref={timelineRef} onPointerDown={(event) => seek(timeFromPointer(event.clientX))} onPointerMove={drag} onPointerUp={finishDrag} onPointerCancel={finishDrag} aria-label="音乐裁剪进度条">
      <div className="audio-trim-track" />
      <div className="audio-trim-selection" style={{ left: `${startPercent}%`, width: `${Math.max(0, endPercent - startPercent)}%` }} />
      <div className="audio-trim-playhead" style={{ left: `${currentPercent}%` }} />
      <div className="audio-trim-handle start" role="slider" tabIndex={0} aria-label="裁剪开始端点" aria-valuemin={0} aria-valuemax={Math.max(0, end - 0.25)} aria-valuenow={start} style={{ left: `${startPercent}%` }} onPointerDown={(event) => beginDrag("start", event)} onKeyDown={(event) => nudge("start", event)}><span /></div>
      <div className="audio-trim-handle end" role="slider" tabIndex={0} aria-label="裁剪结束端点" aria-valuemin={Math.min(duration, start + 0.25)} aria-valuemax={duration} aria-valuenow={end} style={{ left: `${endPercent}%` }} onPointerDown={(event) => beginDrag("end", event)} onKeyDown={(event) => nudge("end", event)}><span /></div>
    </div>
    <div className="audio-trim-scale"><span>{formatAudioTime(0)}</span><span>拖动左右端点选择保留范围；点击进度条可定位播放</span><span>{formatAudioTime(duration)}</span></div>
  </div>;
}
const DIGITAL_HUMAN_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
function ImageDropPasteZone({ label, hint, file, onChange, onError }: { label: string; hint: string; file: File | null; onChange: (file: File | null) => void; onError: (message: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null); const [previewUrl, setPreviewUrl] = useState(""); const [dragActive, setDragActive] = useState(false);
  useEffect(() => { if (!file) { setPreviewUrl(""); return; } const url = URL.createObjectURL(file); setPreviewUrl(url); return () => URL.revokeObjectURL(url); }, [file]);
  function acceptImage(candidate: File | null) {
    if (!candidate) return onError(`${label}没有检测到可用图片`);
    if (!DIGITAL_HUMAN_IMAGE_TYPES.has(candidate.type) && !/\.(png|jpe?g|webp)$/i.test(candidate.name)) return onError(`${label}只支持 PNG、JPG、JPEG 或 WEBP`);
    if (candidate.size > 50 * 1024 * 1024) return onError(`${label}不能超过50MB`);
    onError(""); onChange(candidate);
  }
  function pastedImage(event: ClipboardEvent<HTMLDivElement>) { const item = Array.from(event.clipboardData.items).find((entry) => entry.kind === "file" && entry.type.startsWith("image/")); const image = item?.getAsFile() || Array.from(event.clipboardData.files).find((entry) => entry.type.startsWith("image/")) || null; if (!image) return; event.preventDefault(); acceptImage(image); }
  function droppedImage(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setDragActive(false); const image = Array.from(event.dataTransfer.files).find((entry) => entry.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(entry.name)) || null; acceptImage(image); }
  return <div className={`digital-human-image-zone ${file ? "has-file" : ""} ${dragActive ? "drop-active" : ""}`} role="button" tabIndex={0} aria-label={`${label}选择、粘贴和拖放区`} onClick={() => inputRef.current?.click()} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inputRef.current?.click(); } }} onPaste={pastedImage} onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragActive(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false); }} onDrop={droppedImage}>
    <input ref={inputRef} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => acceptImage(event.target.files?.[0] || null)} />
    {file && previewUrl ? <><img src={previewUrl} alt={`${label}预览`} /><div><strong>{label}</strong><span>{file.name}</span><small>点击替换，也可重新粘贴或拖入</small></div><button type="button" onClick={(event) => { event.stopPropagation(); onChange(null); if (inputRef.current) inputRef.current.value = ""; }}>移除</button></> : <><span className="upload-symbol">＋</span><div><strong>{label}</strong><span>{hint}</span><small>点击选择、Ctrl+V粘贴或拖入 · 最大50MB</small></div></>}
  </div>;
}
function phaseLabel(index: number) { return index === 0 ? "任务准备" : `S${String(index).padStart(2, "0")}`; }
function segmentReviewWindow(sourceSeconds: number, segmentIndex: number, segments?: readonly Segment[]) {
  const independent = segments?.find((segment) => segment.index === segmentIndex);
  if (independent?.sourceStartSeconds !== undefined && independent.sourceEndSeconds !== undefined) return { startSeconds: independent.sourceStartSeconds, durationSeconds: Math.max(0, independent.sourceEndSeconds - independent.sourceStartSeconds) };
  const reviewPlan = planDigitalHumanMusic(sourceSeconds); let deliveredFrames = 0;
  for (const segment of reviewPlan.visibleSegments) {
    const startSeconds = deliveredFrames / 24; const durationSeconds = Math.min(segment.deliveryFrames / 24, Math.max(0, sourceSeconds - startSeconds));
    deliveredFrames += segment.deliveryFrames;
    if (segment.index === segmentIndex) return { startSeconds, durationSeconds };
  }
  throw new Error(`找不到S${String(segmentIndex).padStart(2, "0")}的审片时间范围`);
}
function hasTaskStarted(task: Task) {
  const phases = [task.qualityRun, task.transitionRun, task.preroll, ...task.segments, task.assembly].filter(Boolean) as Phase[];
  return phases.some((phase) => Boolean(phase.promptId) || phase.status === "queued" || phase.status === "processing" || phase.status === "success");
}
function isIndependentMusicTask(task: Task) { return task.kind === "music" && !task.qualityMode; }
function splitSpeechPrompt(value: string, count: number) {
  const sentences = value.trim().split(/(?<=[。！？!?；;])|\n+/).map((item) => item.trim()).filter(Boolean);
  if (!sentences.length) return Array.from({ length: count }, () => "自然清晰地口播，稳定眼神，轻微表情，镜头保持胸像近景");
  const buckets = Array.from({ length: count }, () => [] as string[]);
  sentences.forEach((sentence, index) => buckets[Math.min(count - 1, Math.floor(index * count / sentences.length))].push(sentence));
  return buckets.map((parts, index) => parts.length ? `自然清晰地口播以下内容，保持稳定眼神和轻微表情：${parts.join("")}` : `第${index + 1}段保持自然停顿、呼吸和稳定眼神，不增加新的台词。`);
}
function migrateTask(value: Record<string, unknown>): Task | null {
  if (!value.id || !Array.isArray(value.segments)) return null; const legacy = value as Record<string, any>;
  const kind: DigitalHumanKind = legacy.kind === "speech" ? "speech" : "music";
  const qualityMode = Boolean(legacy.qualityMode);
  const transitionPolicy: DigitalHumanTransitionPolicy = legacy.transitionPolicy === "auto-cutaway-over-2p4s" ? "auto-cutaway-over-2p4s" : "none";
  const vocalSilences = Array.isArray(legacy.vocalSilences) ? legacy.vocalSilences.filter((item: unknown) => typeof item === "object" && item !== null && Number.isFinite((item as DigitalHumanVocalSilence).startSeconds) && Number.isFinite((item as DigitalHumanVocalSilence).endSeconds)) : [];
  let independentShots: ReturnType<typeof planDigitalHumanIndependentTransitionShots> = [];
  try { if (kind === "music" && !qualityMode) independentShots = planDigitalHumanIndependentTransitionShots(Number(legacy.sourceSeconds), vocalSilences, transitionPolicy); } catch { /* retain legacy task when its stored duration is invalid */ }
  return { ...legacy, kind, speechSource: legacy.speechSource === "prompt" ? "prompt" : "audio",
    visualMode: legacy.visualMode === "references" ? "references" : "first-frame", firstFrame: legacy.firstFrame || undefined,
    characterDescription: legacy.characterDescription || "", sceneDescription: legacy.sceneDescription || "", conditioningAudio: legacy.conditioningAudio || legacy.vocalStem || undefined,
    sourceAudioAsset: legacy.sourceAudioAsset || legacy.originalMusicAsset || undefined, resolution: legacy.resolution || "480p", aspectRatio: legacy.aspectRatio || "16:9",
    steps: Number.isInteger(legacy.steps) ? legacy.steps : 6, accelerationModel: legacy.accelerationModel === "none" ? "none" : "turbo4",
    sage: Boolean(legacy.sage), spectrum: Boolean(legacy.spectrum), turboLowVram: legacy.turboLowVram !== false, qualityMode,
    transitionPolicy, vocalSilences, ...(independentShots.length ? { transitionRun: legacy.transitionRun || { status: "waiting" }, preroll: { status: "success" }, segments: independentShots.map((shot) => ({ index: shot.index, role: shot.role, sourceStartSeconds: shot.sourceStartSeconds, sourceEndSeconds: shot.sourceEndSeconds, sourceStartFrame: shot.sourceStartFrame, sourceEndFrame: shot.sourceEndFrame, deliveryFrames: shot.deliveryFrames, sampleFrames: shot.sampleFrames, status: "waiting", direction: shot.defaultDirection })) } : {}),
    autoRun: false } as Task;
}

export default function DigitalHumanWorkbench({ online, lowVram, ready, audioReady, audioMediaReady, audioReason, audioMediaReason, sageAvailable, spectrumAvailable, turboReady }: Props) {
  const [kind, setKind] = useState<DigitalHumanKind>("music"); const [speechSource, setSpeechSource] = useState<DigitalHumanSpeechSource>("audio");
  const [visualMode, setVisualMode] = useState<DigitalHumanVisualMode>("first-frame"); const [title, setTitle] = useState("音乐演唱数字人");
  const [firstFrame, setFirstFrame] = useState<File | null>(null); const [characterImage, setCharacterImage] = useState<File | null>(null); const [sceneImage, setSceneImage] = useState<File | null>(null);
  const [characterDescription, setCharacterDescription] = useState(""); const [sceneDescription, setSceneDescription] = useState("");
  const [sourceAudio, setSourceAudio] = useState<File | null>(null); const [duration, setDuration] = useState(0); const [speechPrompt, setSpeechPrompt] = useState(""); const [promptDuration, setPromptDuration] = useState(8);
  const [resolution, setResolution] = useState<ResolutionKey>("480p"); const [aspectRatio, setAspectRatio] = useState<AspectRatioKey>("16:9");
  const [customWidth, setCustomWidth] = useState(864); const [customHeight, setCustomHeight] = useState(480); const [steps, setSteps] = useState(20);
  const [accelerationModel, setAccelerationModel] = useState<DigitalHumanAcceleration>("none"); const [sage, setSage] = useState(sageAvailable); const [spectrum, setSpectrum] = useState(false);
  const [qualityMode, setQualityMode] = useState(false);
  const [transitionPolicy, setTransitionPolicy] = useState<DigitalHumanTransitionPolicy>("none");
  const [turboLowVram, setTurboLowVram] = useState(lowVram); const [seed, setSeed] = useState(() => Math.floor(Math.random() * 4_294_967_295));
  const [autoRun, setAutoRun] = useState(true); const sageTouchedRef = useRef(false);
  const [task, setTask] = useState<Task | null>(null); const [busy, setBusy] = useState(false); const [busyStage, setBusyStage] = useState("");
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const finalizingRef = useRef(false);
  const reviewBuildingRef = useRef(false); const [reviewBusy, setReviewBusy] = useState(false); const [reviewError, setReviewError] = useState("");
  const previewSubmittingRef = useRef(""); const previewFinalizingRef = useRef("");

  const [toolAudio, setToolAudio] = useState<File | null>(null); const [toolDuration, setToolDuration] = useState(0); const [toolStart, setToolStart] = useState(0); const [toolEnd, setToolEnd] = useState(0);
  const [toolBusy, setToolBusy] = useState(false); const [toolNotice, setToolNotice] = useState(""); const [toolError, setToolError] = useState(""); const [toolOutputs, setToolOutputs] = useState<AudioToolMedia[]>([]); const [toolSelection, setToolSelection] = useState<ToolAudioSelection | null>(null);

  const effectiveDuration = kind === "speech" && speechSource === "prompt" ? promptDuration : duration;
  const plan = useMemo<DigitalHumanPlan | null>(() => { try { return effectiveDuration ? planDigitalHumanMusic(effectiveDuration) : null; } catch { return null; } }, [effectiveDuration]);
  const needsAudio = kind === "music" || speechSource === "audio";
  const audioBlocked = needsAudio && (kind === "music" ? !audioReady : !audioMediaReady);
  const blocked = !online ? "等待连接 ComfyUI" : !ready ? "后端缺少数字人灵活首段、Ref2VA或Herrgotts续接组件" : audioBlocked ? (kind === "music" ? audioReason || "本机人声分离组件未就绪" : audioMediaReason || "本机FFmpeg组件未就绪") : qualityMode && !turboReady ? "口型优先路线需要完整Turbo v4节点与LoRA" : accelerationModel === "turbo4" && !turboReady ? "当前后端未检测到完整Turbo v4节点与LoRA" : "";
  const taskStarted = task ? hasTaskStarted(task) : false;
  const taskCutaways = task ? planDigitalHumanTransitionCutaways(task.sourceSeconds, task.vocalSilences, task.transitionPolicy) : [];
  const taskNeedsAudio = task ? task.kind === "music" || task.speechSource === "audio" : false;
  const taskBlocked = !task ? "" : !online ? "等待连接 ComfyUI" : !ready ? "后端缺少数字人灵活首段、Ref2VA或Herrgotts续接组件" : taskNeedsAudio && task.kind === "music" && !audioReady ? audioReason || "本机人声分离组件未就绪" : taskNeedsAudio && task.kind === "speech" && !audioMediaReady ? audioMediaReason || "本机FFmpeg组件未就绪" : task.accelerationModel === "turbo4" && !turboReady ? "当前后端未检测到完整Turbo v4节点与LoRA" : "";

  useEffect(() => { void window.h3Desktop?.loadDigitalHumanTasks().then((items) => { const latest = items[0] as Record<string, unknown> | undefined; const migrated = latest ? migrateTask(latest) : null; if (migrated) setTask(migrated); }).catch(() => undefined); }, []);
  useEffect(() => { void window.h3Desktop?.loadLatestDigitalHumanAudioToolResult().then((outputs) => { if (outputs.length) setToolOutputs(outputs); }).catch(() => undefined); }, []);
  useEffect(() => { if (task && window.h3Desktop) void window.h3Desktop.saveDigitalHumanTasks([task]).catch(() => undefined); }, [task]);
  useEffect(() => { if (!sageAvailable) setSage(false); else if (!sageTouchedRef.current) setSage(true); }, [sageAvailable]);
  useEffect(() => {
    if (!task?.finalMedia || !window.h3Desktop?.buildDigitalHumanSegmentReviews || reviewBuildingRef.current || task.segments.every((segment) => segment.reviewMedia)) return;
    let cancelled = false; reviewBuildingRef.current = true; setReviewBusy(true); setReviewError("");
    const reviewPlan = planDigitalHumanMusic(task.sourceSeconds); let deliveredFrames = 0;
    const reviewSegments = reviewPlan.visibleSegments.map((segment) => { const startSeconds = deliveredFrames / 24; const durationSeconds = Math.min(segment.deliveryFrames / 24, Math.max(0, task.sourceSeconds - startSeconds)); deliveredFrames += segment.deliveryFrames; return { index: segment.index, startSeconds, durationSeconds }; }).filter((segment) => segment.durationSeconds > 0);
    void window.h3Desktop.buildDigitalHumanSegmentReviews({ taskId: task.id, finalMedia: task.finalMedia, segments: reviewSegments }).then((result) => {
      if (cancelled) return;
      setTask((current) => !current ? current : { ...current, segments: current.segments.map((segment) => { const review = result.reviews.find((item) => item.index === segment.index); return review ? { ...segment, reviewMedia: review.media, reviewStartSeconds: review.startSeconds, reviewSeconds: review.durationSeconds } : segment; }), updatedAt: new Date().toISOString() });
    }).catch((cause) => { if (!cancelled) setReviewError(cause instanceof Error ? cause.message : "分段审片生成失败"); }).finally(() => { reviewBuildingRef.current = false; if (!cancelled) setReviewBusy(false); });
    return () => { cancelled = true; };
  }, [task?.id, task?.finalMedia?.filename]);
  useEffect(() => {
    if (!task) return;
    const candidates = [
      ...(task.qualityRun ? [{ kind: "quality" as const, phase: task.qualityRun }] : []),
      ...(task.transitionRun ? [{ kind: "transition" as const, phase: task.transitionRun }] : []),
      { kind: "preroll" as const, phase: task.preroll },
      ...task.segments.flatMap((segment) => [{ kind: "segment" as const, segmentIndex: segment.index, phase: segment }, ...(segment.preview ? [{ kind: "preview" as const, segmentIndex: segment.index, phase: segment.preview }] : [])]),
      ...(task.assembly ? [{ kind: "assembly" as const, phase: task.assembly }] : []),
    ];
    const active = candidates.find((item) => item.phase.status === "queued" && item.phase.promptId);
    if (!active?.phase.promptId) return; const activePromptId = active.phase.promptId;
    const timer = window.setInterval(() => { void requestJson(`/api/digital-human/status?promptId=${encodeURIComponent(activePromptId)}`).then(async (result) => {
      if (result.status === "running") return;
      if (active.kind === "transition") {
        const phase: Phase = result.status === "success" ? { status: "success", promptId: activePromptId } : { status: "failed", promptId: activePromptId, error: result.error || "独立过渡镜头模型任务未成功完成" };
        setTask((current) => current ? { ...current, transitionRun: phase, autoRun: phase.status === "failed" ? false : current.autoRun, segments: phase.status === "success" ? current.segments.map((segment) => ({ ...segment, status: "success", promptId: activePromptId })) : current.segments.map((segment) => ({ ...segment, status: "waiting" })), updatedAt: new Date().toISOString() } : current);
        if (phase.status === "success") setNotice("独立镜头模型任务已完成，正在无潜变量续接地硬切拼接，并按原曲时间轴逐段裁回。"); else setError(phase.error || "独立过渡镜头模型任务失败");
        return;
      }
      if (active.kind === "quality") {
        const phase: Phase = result.status === "success" ? { status: "success", promptId: activePromptId } : { status: "failed", promptId: activePromptId, error: result.error || "口型优先连续生成未成功完成" };
        setTask((current) => current ? { ...current, qualityRun: phase, autoRun: phase.status === "failed" ? false : current.autoRun, preroll: phase.status === "success" ? { status: "success", promptId: activePromptId } : { status: "failed", promptId: activePromptId, error: phase.error }, segments: phase.status === "success" ? current.segments.map((segment) => ({ ...segment, status: "success", promptId: activePromptId })) : current.segments.map((segment) => ({ index: segment.index, direction: segment.direction, status: "waiting" })), updatedAt: new Date().toISOString() } : current);
        if (phase.status === "success") setNotice("口型优先单工作流已完成全部可见段，正在准备完整成片。"); else setError(phase.error || "口型优先连续生成失败");
        return;
      }
      if (active.kind === "preview" && result.status === "success") {
        const finalizingKey = `${task.id}:${active.segmentIndex}:${activePromptId}`; if (previewFinalizingRef.current === finalizingKey) return; previewFinalizingRef.current = finalizingKey;
        setTask((current) => current ? { ...current, segments: current.segments.map((segment) => segment.index === active.segmentIndex ? { ...segment, preview: { status: "processing", promptId: activePromptId } } : segment), updatedAt: new Date().toISOString() } : current);
        try {
          if (!window.h3Desktop) throw new Error("分段审片仅在PRISM H3桌面版中可用");
          const modelMedia = await window.h3Desktop.findDigitalHumanSegmentReviewOutput(task.id, active.segmentIndex);
          if (!modelMedia) throw new Error(`S${String(active.segmentIndex).padStart(2, "0")}解码完成，但没有找到本段审片视频`);
          const reviewWindow = segmentReviewWindow(task.sourceSeconds, active.segmentIndex, task.segments);
          const finalized = await window.h3Desktop.finalizeDigitalHumanSegmentReview({ taskId: task.id, segmentIndex: active.segmentIndex, sourceAudioAsset: task.sourceAudioAsset, ...reviewWindow, modelMedia });
          setTask((current) => current ? { ...current, segments: current.segments.map((segment) => segment.index === active.segmentIndex ? { ...segment, preview: { status: "success", promptId: activePromptId }, reviewMedia: finalized.media, reviewStartSeconds: finalized.startSeconds, reviewSeconds: finalized.actualSeconds } : segment), updatedAt: new Date().toISOString() } : current);
          setNotice(`S${String(active.segmentIndex).padStart(2, "0")}审片窗口已生成，可以先检查口型再继续。`);
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "分段审片处理失败";
          setTask((current) => current ? { ...current, autoRun: false, segments: current.segments.map((segment) => segment.index === active.segmentIndex ? { ...segment, preview: { status: "failed", promptId: activePromptId, error: message } } : segment), updatedAt: new Date().toISOString() } : current); setError(message);
        } finally { previewFinalizingRef.current = ""; }
        return;
      }
      if (active.kind === "assembly" && result.status === "success") {
        if (finalizingRef.current) return; finalizingRef.current = true;
        setTask((current) => current ? { ...current, assembly: { status: "processing", promptId: activePromptId }, updatedAt: new Date().toISOString() } : current);
        try { if (!window.h3Desktop) throw new Error("最终成片恢复仅在PRISM H3桌面版中可用"); const modelMedia = await window.h3Desktop.findDigitalHumanOutput(task.id);
          if (!modelMedia) throw new Error("合并已经完成，但没有在当前数字人任务目录找到MODEL成片");
          if (task.kind === "speech" && task.speechSource === "prompt") {
            const finalized = await window.h3Desktop.finalizeDigitalHumanGeneratedVideo({ taskId: task.id, title: task.title, targetSeconds: task.sourceSeconds, modelMedia });
            setTask((current) => current ? { ...current, assembly: { status: "success", promptId: activePromptId }, finalMedia: finalized.media, finalSeconds: finalized.actualSeconds, updatedAt: new Date().toISOString() } : current);
            setNotice(`文字口播已精确裁到 ${finalized.actualSeconds.toFixed(3)} 秒，并保留H3生成的声音和口型。`);
          } else {
            if (!task.sourceAudioAsset) throw new Error("源音频记录缺失，无法完成最终换轨");
            const finalized = await window.h3Desktop.finalizeDigitalHumanVideo({ taskId: task.id, title: task.title, originalMusicAsset: task.sourceAudioAsset, modelMedia, ...(isIndependentMusicTask(task) ? { independentShots: task.segments.map((segment) => ({ sampleFrames: segment.sampleFrames || 0, deliveryFrames: segment.deliveryFrames || 0 })) } : {}) });
            setTask((current) => current ? { ...current, assembly: { status: "success", promptId: activePromptId }, finalMedia: finalized.media, finalSeconds: finalized.actualSeconds, updatedAt: new Date().toISOString() } : current);
            setNotice(`源音频已精确换回，最终时长 ${finalized.actualSeconds.toFixed(3)} 秒，并已完成全流解码检查。`);
          }
        } catch (cause) { setTask((current) => current ? { ...current, assembly: { status: "failed", promptId: activePromptId, error: cause instanceof Error ? cause.message : "最终成片处理失败" }, updatedAt: new Date().toISOString() } : current); }
        finally { finalizingRef.current = false; } return;
      }
      const phase: Phase = result.status === "success" ? { status: "success", promptId: activePromptId } : { status: "failed", promptId: activePromptId, error: result.error || "后端任务未成功完成" };
      setTask((current) => { if (!current) return current; if (active.kind === "preroll") return { ...current, preroll: phase, updatedAt: new Date().toISOString() };
        if (active.kind === "segment") return { ...current, autoRun: phase.status === "failed" ? false : current.autoRun, segments: current.segments.map((item) => item.index === active.segmentIndex ? { ...item, ...phase } : item), updatedAt: new Date().toISOString() };
        if (active.kind === "preview") return { ...current, autoRun: false, segments: current.segments.map((item) => item.index === active.segmentIndex ? { ...item, preview: phase } : item), updatedAt: new Date().toISOString() };
        return { ...current, assembly: phase, updatedAt: new Date().toISOString() }; });
    }).catch(() => undefined); }, 3500); return () => window.clearInterval(timer);
  }, [task]);
  useEffect(() => {
    if (!task || task.qualityMode || isIndependentMusicTask(task) || task.finalMedia || task.assembly?.status === "queued" || task.assembly?.status === "processing") return;
    if ([task.preroll, ...task.segments, ...task.segments.map((segment) => segment.preview)].some((phase) => phase?.status === "queued" || phase?.status === "processing")) return;
    const segment = task.segments.find((item) => item.status === "success" && !item.reviewMedia && (!item.preview || item.preview.status === "waiting"));
    if (!segment) return; const key = `${task.id}:${segment.index}`; if (previewSubmittingRef.current === key) return;
    const timer = window.setTimeout(() => void submitSegmentPreview(segment.index), 250); return () => window.clearTimeout(timer);
  }, [task]);
  useEffect(() => {
    if (!task?.autoRun || busy || taskBlocked || task.finalMedia) return;
    if ([task.qualityRun, task.preroll, ...task.segments, ...task.segments.map((segment) => segment.preview), task.assembly].some((phase) => phase?.status === "queued" || phase?.status === "processing")) return;
    if (isIndependentMusicTask(task)) {
      const timer = window.setTimeout(() => {
        if (!task.transitionRun || task.transitionRun.status === "waiting") return void submitIndependentMusicRun();
        if (task.transitionRun.status === "success" && task.segments.every((segment) => segment.status === "success") && !task.assembly) void submitAssembly();
      }, 350);
      return () => window.clearTimeout(timer);
    }
    if (task.qualityMode) {
      const timer = window.setTimeout(() => {
        if (!task.qualityRun || task.qualityRun.status === "waiting") return void submitQualityRun();
        if (task.qualityRun.status === "success" && task.segments.every((segment) => segment.status === "success") && !task.assembly) void submitAssembly();
      }, 350);
      return () => window.clearTimeout(timer);
    }
    if (task.segments.some((segment) => segment.status === "success" && !segment.reviewMedia && segment.preview?.status !== "failed")) return;
    const timer = window.setTimeout(() => {
      if (task.preroll.status === "waiting") return void submitPhase(0);
      if (task.preroll.status !== "success") return;
      const next = task.segments.find((segment) => segment.status === "waiting" && (segment.index === 1 || task.segments[segment.index - 2]?.status === "success"));
      if (next) return void submitPhase(next.index);
      if (task.segments.every((segment) => segment.status === "success") && !task.assembly) void submitAssembly();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [task, busy, taskBlocked]);

  function changeKind(next: DigitalHumanKind) {
    setKind(next);
    // 独立镜头仅是音乐演唱的默认路由，不能借此悄然改变口播的既有质量优先默认值。
    if (next === "music") { setQualityMode(false); setTransitionPolicy("none"); setAutoRun(false); }
    else { setQualityMode(true); setTransitionPolicy("none"); }
    if (title === "音乐演唱数字人" || title === "口播数字人") setTitle(next === "speech" ? "口播数字人" : "音乐演唱数字人");
    setError("");
  }
  function chooseKind(next: DigitalHumanKind) {
    if (!task) return changeKind(next);
    if (task.kind === next) return;
    if (!window.confirm(`当前${task.kind === "music" ? "音乐演唱" : "口播"}草稿尚未提交。要离开它并新建${next === "music" ? "音乐演唱" : "口播"}任务吗？`)) return;
    setTask(null); setNotice(""); setError(""); changeKind(next);
  }
  function updateTaskSettings(patch: Partial<Pick<Task, "resolution" | "aspectRatio" | "customWidth" | "customHeight" | "steps" | "accelerationModel" | "sage" | "spectrum" | "turboLowVram" | "seed">>) {
    setTask((current) => {
      if (!current || hasTaskStarted(current)) return current;
      const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
      if (next.accelerationModel === "turbo4") { next.steps = 6; next.spectrum = false; }
      return next;
    });
  }
  function startTask() {
    setError(""); setNotice("");
    setTask((current) => current ? { ...current, autoRun: true, transitionRun: isIndependentMusicTask(current) && current.transitionRun?.status === "failed" ? { status: "waiting" } : current.transitionRun, qualityRun: current.qualityMode && current.qualityRun?.status === "failed" ? { status: "waiting" } : current.qualityRun, preroll: !current.qualityMode && current.kind !== "music" && current.preroll.status === "failed" ? { status: "waiting" } : current.preroll, updatedAt: new Date().toISOString() } : current);
  }
  function updateSegment(index: number, direction: string) { setTask((current) => {
    if (!current) return current;
    if (isIndependentMusicTask(current)) return { ...current, transitionRun: { status: "waiting" }, autoRun: false, segments: current.segments.map((item) => item.index === index ? { ...item, direction, status: "waiting", promptId: undefined } : { ...item, status: "waiting", promptId: undefined }), assembly: undefined, finalMedia: undefined, finalSeconds: undefined, updatedAt: new Date().toISOString() };
    return { ...current, segments: current.segments.map((item) => item.index < index ? item : item.index === index ? { index: item.index, direction, status: "waiting" } : { index: item.index, direction: item.direction, status: "waiting" }), assembly: undefined, finalMedia: undefined, finalSeconds: undefined, updatedAt: new Date().toISOString() };
  }); }
  function setSegmentReview(index: number, reviewStatus: "passed" | "lip-sync-issue") { setTask((current) => current ? { ...current, segments: current.segments.map((segment) => segment.index === index ? { ...segment, reviewStatus } : segment), updatedAt: new Date().toISOString() } : current); }

  async function submitSegmentPreview(segmentIndex: number) {
    if (!task || !window.h3Desktop) return setError("分段审片仅在PRISM H3桌面版中可用");
    const key = `${task.id}:${segmentIndex}`; if (previewSubmittingRef.current === key) return; previewSubmittingRef.current = key; setError("");
    setTask((current) => current ? { ...current, segments: current.segments.map((segment) => segment.index === segmentIndex ? { ...segment, preview: { status: "processing" } } : segment), updatedAt: new Date().toISOString() } : current);
    try {
      const result = await requestJson("/api/digital-human/segment-review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chainId: task.id, title: task.title, segmentIndex }) });
      setTask((current) => current ? { ...current, segments: current.segments.map((segment) => segment.index === segmentIndex ? { ...segment, preview: { status: "queued", promptId: result.promptId } } : segment), updatedAt: new Date().toISOString() } : current);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "分段审片提交失败";
      setTask((current) => current ? { ...current, autoRun: false, segments: current.segments.map((segment) => segment.index === segmentIndex ? { ...segment, preview: { status: "failed", error: message } } : segment), updatedAt: new Date().toISOString() } : current); setError(message);
    } finally { previewSubmittingRef.current = ""; }
  }

  async function runAudioTool(separate: boolean) {
    setToolError(""); setToolNotice(""); if (!toolAudio || !toolDuration) return setToolError("请先选择音乐文件");
    if (!window.h3Desktop) return setToolError("独立音频工具仅在PRISM H3桌面版中可用"); if (!audioMediaReady) return setToolError(audioMediaReason || "FFmpeg组件未就绪"); if (separate && !audioReady) return setToolError(audioReason || "人声分离组件未就绪");
    setToolBusy(true);
    try { const taskId = `dha-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`; const asset = await window.h3Desktop.saveDraftAsset({ name: toolAudio.name, bytes: await toolAudio.arrayBuffer() });
      const result = await window.h3Desktop.processDigitalHumanAudioTool({ taskId, title: toolAudio.name.replace(/\.[^.]+$/, ""), sourceAudioAsset: asset.stored, startSeconds: toolStart, endSeconds: toolEnd || toolDuration, separate });
      setToolOutputs(result.outputs); setToolNotice(separate ? "裁切和人声分离完成：已输出裁切混音、人声、伴奏三份文件。" : "音乐裁切完成，结果已保存到PRISM H3输出目录。");
    } catch (cause) { setToolError(cause instanceof Error ? cause.message : "音频处理失败"); } finally { setToolBusy(false); }
  }

  async function useToolMixAsSource() {
    const mix = toolOutputs.find((media) => media.role === "mix"); if (!mix || !window.h3Desktop) return setToolError("没有可复用的裁切混音");
    setToolBusy(true); setToolError("");
    try { const vocals = toolOutputs.find((media) => media.role === "vocals"); const imported = await window.h3Desktop.importDigitalHumanAudioToolResult({ sourceMedia: mix, ...(vocals ? { conditioningMedia: vocals } : {}) });
      setToolSelection(imported); setSourceAudio(null); setDuration(imported.sourceSeconds); setKind("music"); setSpeechSource("audio"); setTitle((current) => current === "口播数字人" ? "音乐演唱数字人" : current); setToolNotice(`已把“${imported.filename}”设为下方音乐参考${imported.conditioningAsset ? "，并复用已分离人声" : ""}。`); }
    catch (cause) { setToolError(cause instanceof Error ? cause.message : "音频结果复用失败"); } finally { setToolBusy(false); }
  }

  async function createTask() {
    setError(""); setNotice(""); if (blocked) return setError(blocked); if (!plan) return setError("请提供有效音频时长或文字口播时长");
    if (qualityMode && (speechSource === "prompt" || !needsAudio)) return setError("口型优先路线当前需要真实音乐或口播音频");
    if (qualityMode && visualMode !== "first-frame") return setError("口型优先路线当前需要人物已在场景中的成品首帧");
    if (transitionPolicy === "auto-cutaway-over-2p4s" && kind !== "music") return setError("自动过渡镜头当前只适用于音乐演唱");
    if (transitionPolicy === "auto-cutaway-over-2p4s" && qualityMode) return setError("自动过渡镜头需要使用独立分镜候选，而不是连续口型优先路线");
    if (visualMode === "first-frame" && !firstFrame) return setError("首帧模式需要上传人物已经在场景中的成品首帧");
    if (visualMode === "references" && !characterImage && !characterDescription.trim()) return setError("未提供人物图时，请填写人物文字描述");
    if (visualMode === "references" && !sceneImage && !sceneDescription.trim()) return setError("未提供场景图时，请填写场景文字描述");
    if (needsAudio && !sourceAudio && !toolSelection) return setError(`请提供完整${kind === "music" ? "音乐" : "口播音频"}`);
    if (kind === "speech" && speechSource === "prompt" && !speechPrompt.trim()) return setError("请填写口播台词或提示词");
    if (!window.h3Desktop) return setError("数字人任务仅在PRISM H3桌面版中可用"); setBusy(true); setBusyStage("正在保存视觉素材…");
    try { const taskId = `dh-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const storedFirst = firstFrame ? (await upload(firstFrame, "image")).stored : undefined; const storedCharacter = characterImage ? (await upload(characterImage, "image")).stored : undefined; const storedScene = sceneImage ? (await upload(sceneImage, "image")).stored : undefined;
      let conditioningAudio: string | undefined; let sourceAudioAsset: string | undefined; let exactSeconds = effectiveDuration; let vocalSilences: DigitalHumanVocalSilence[] = []; let singingConditioningAudio: DigitalHumanIndependentSingingAudio[] | undefined;
      if (needsAudio && (sourceAudio || toolSelection)) { setBusyStage(kind === "music" ? "正在准备人声条件…" : "正在规范化口播音频…");
        if (toolSelection) sourceAudioAsset = toolSelection.sourceAsset; else if (sourceAudio) { const originalAsset = await window.h3Desktop.saveDraftAsset({ name: sourceAudio.name, bytes: await sourceAudio.arrayBuffer() }); sourceAudioAsset = originalAsset.stored; }
        const prepared = await window.h3Desktop.separateDigitalHumanAudio({ taskId, originalMusicAsset: sourceAudioAsset!, ...(kind === "music" && toolSelection?.conditioningAsset ? { preparedConditioningAsset: toolSelection.conditioningAsset } : {}), kind }); conditioningAudio = prepared.conditioningAudio; exactSeconds = prepared.sourceSeconds; vocalSilences = prepared.vocalSilences; }
      const exactPlan = planDigitalHumanMusic(exactSeconds); const independentMusic = kind === "music" && !qualityMode; const independentShots = independentMusic ? planDigitalHumanIndependentTransitionShots(exactSeconds, vocalSilences, transitionPolicy) : [];
      if (independentMusic && storedFirst) {
        const singingShots = independentShots.filter((shot) => shot.role === "singing").map(({ index, sourceStartFrame, sourceEndFrame }) => ({ shotIndex: index, sourceStartFrame, sourceEndFrame }));
        if (singingShots.length) { setBusyStage("正在按镜头裁切演唱人声并对齐起唱…"); singingConditioningAudio = await window.h3Desktop.prepareDigitalHumanIndependentSingingAudio({ taskId, singingShots }); }
      }
      const now = new Date().toISOString(); const promptSegments = kind === "speech" && speechSource === "prompt" ? splitSpeechPrompt(speechPrompt, exactPlan.visibleSegments.length) : [];
      setTask({ id: taskId, kind, speechSource, visualMode, title: title.trim() || (kind === "speech" ? "口播数字人" : "音乐演唱数字人"), firstFrame: storedFirst, characterImage: storedCharacter, sceneImage: storedScene,
        characterDescription: characterDescription.trim(), sceneDescription: sceneDescription.trim(), conditioningAudio, sourceAudioAsset, sourceSeconds: exactSeconds, transitionPolicy, vocalSilences, singingConditioningAudio, resolution, aspectRatio,
        ...(resolution === "custom" ? { customWidth, customHeight } : {}), steps: qualityMode ? 6 : steps, accelerationModel: qualityMode ? "turbo4" : accelerationModel, sage: qualityMode ? false : sage && sageAvailable, spectrum: qualityMode ? false : spectrum && spectrumAvailable && accelerationModel === "none", turboLowVram: qualityMode ? lowVram : accelerationModel === "turbo4" && turboLowVram, seed,
        qualityMode, autoRun: independentMusic ? false : autoRun, ...(qualityMode ? { qualityRun: { status: "waiting" as const } } : {}), ...(independentMusic ? { transitionRun: { status: "waiting" as const } } : {}), preroll: independentMusic ? { status: "success" as const } : { status: "waiting" }, segments: independentMusic ? independentShots.map((shot) => ({ index: shot.index, role: shot.role, sourceStartSeconds: shot.sourceStartSeconds, sourceEndSeconds: shot.sourceEndSeconds, sourceStartFrame: shot.sourceStartFrame, sourceEndFrame: shot.sourceEndFrame, deliveryFrames: shot.deliveryFrames, sampleFrames: shot.sampleFrames, status: "waiting" as const, direction: shot.defaultDirection })) : exactPlan.visibleSegments.map((segment, index) => ({ index: segment.index, status: "waiting" as const, direction: promptSegments[index] || (kind === "speech" ? "自然清晰地口播，保持稳定胸像近景" : "克制自然地演唱，保持稳定胸像近景") })), createdAt: now, updatedAt: now });
      const cutaways = planDigitalHumanTransitionCutaways(exactSeconds, vocalSilences, transitionPolicy);
      setNotice(independentMusic ? `已建立独立音乐镜头链：检测到 ${vocalSilences.length} 段无人声，中段严格大于2.4秒的插镜为 ${cutaways.length} 段；共 ${independentShots.length} 个可编辑镜头。点击开始后才会提交一次独立镜头模型任务。` : qualityMode ? "已建立口型优先连续实验：将用一个工作流内存续接全部段，再合并并换回源音频。" : autoRun ? "任务已建立，正在准备并连续生成全部可见分段；完成后会自动合并。" : kind === "speech" && speechSource === "prompt" ? `已按 ${exactSeconds.toFixed(2)} 秒建立可编辑文字口播草稿。` : `已按精确时长 ${exactSeconds.toFixed(3)} 秒建立可编辑分段草稿。`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "素材处理失败"); } finally { setBusy(false); setBusyStage(""); }
  }

  async function submitIndependentMusicRun() {
    if (!task || !isIndependentMusicTask(task) || taskBlocked) return setError(taskBlocked || "请先创建独立音乐镜头任务");
    setBusy(true); setError("");
    try {
      const result = await requestJson("/api/digital-human/independent-run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        chainId: task.id, kind: task.kind, speechSource: task.speechSource, visualMode: task.visualMode, title: task.title,
        firstFrame: task.firstFrame, characterImage: task.characterImage, sceneImage: task.sceneImage, characterDescription: task.characterDescription, sceneDescription: task.sceneDescription,
        conditioningAudio: task.conditioningAudio, sourceSeconds: task.sourceSeconds, transitionPolicy: task.transitionPolicy, vocalSilences: task.vocalSilences, singingConditioningAudio: task.singingConditioningAudio, directions: task.segments.map((segment) => segment.direction),
        seed: task.seed, resolution: task.resolution, aspectRatio: task.aspectRatio, customWidth: task.customWidth, customHeight: task.customHeight,
        steps: task.steps, accelerationModel: task.accelerationModel, sage: task.sage, spectrum: task.spectrum, turboLowVram: task.turboLowVram,
      }) });
      setTask((current) => current ? { ...current, transitionRun: { status: "queued", promptId: result.promptId }, segments: current.segments.map((segment) => ({ ...segment, status: "processing", promptId: result.promptId })), assembly: undefined, finalMedia: undefined, finalSeconds: undefined, updatedAt: new Date().toISOString() } : current);
      setNotice("已提交一次独立音乐镜头模型任务：每个镜头从自己的首段条件开始，不读取上一镜头潜变量；失败即停止，不自动重试。");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "独立音乐镜头任务提交失败";
      setTask((current) => current ? { ...current, autoRun: false, transitionRun: { status: "failed", error: message }, segments: current.segments.map((segment) => ({ ...segment, status: "waiting" })), updatedAt: new Date().toISOString() } : current); setError(message);
    } finally { setBusy(false); }
  }

  async function submitQualityRun() {
    if (!task || !task.qualityMode || taskBlocked) return setError(taskBlocked || "请先创建口型优先任务");
    setBusy(true); setError("");
    try {
      const result = await requestJson("/api/digital-human/quality-run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chainId: task.id, kind: task.kind, speechSource: task.speechSource, visualMode: task.visualMode, title: task.title, firstFrame: task.firstFrame, conditioningAudio: task.conditioningAudio, sourceSeconds: task.sourceSeconds, seed: task.seed, resolution: task.resolution, aspectRatio: task.aspectRatio, customWidth: task.customWidth, customHeight: task.customHeight, turboLowVram: task.turboLowVram, performance: task.segments[0]?.direction || "克制自然地表演，保持稳定胸像近景" }) });
      setTask((current) => current ? { ...current, qualityRun: { status: "queued", promptId: result.promptId }, preroll: { status: "processing", promptId: result.promptId }, segments: current.segments.map((segment) => ({ ...segment, status: "processing", promptId: result.promptId })), assembly: undefined, finalMedia: undefined, finalSeconds: undefined, updatedAt: new Date().toISOString() } : current);
      setNotice("已提交一条口型优先连续工作流：内部准备和全部可见段将在同一次生成中完成。");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "口型优先任务提交失败";
      setTask((current) => current ? { ...current, autoRun: false, qualityRun: { status: "failed", error: message }, preroll: { status: "failed", error: message }, segments: current.segments.map((segment) => ({ ...segment, status: "waiting" })), updatedAt: new Date().toISOString() } : current); setError(message);
    } finally { setBusy(false); }
  }

  async function submitPhase(segmentIndex: number) {
    if (!task || taskBlocked) return setError(taskBlocked || "请先创建任务"); const previous = segmentIndex <= 1 ? task.preroll : task.segments[segmentIndex - 2];
    if (segmentIndex > 0 && previous?.status !== "success") return setError(`${phaseLabel(segmentIndex)} 需要等待上一阶段成功后再提交`); const segment = segmentIndex ? task.segments[segmentIndex - 1] : undefined; setBusy(true); setError("");
    try { const result = await requestJson("/api/digital-human/phase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      chainId: task.id, kind: task.kind, speechSource: task.speechSource, visualMode: task.visualMode, title: task.title, firstFrame: task.firstFrame, characterImage: task.characterImage, sceneImage: task.sceneImage,
      characterDescription: task.characterDescription, sceneDescription: task.sceneDescription, conditioningAudio: task.conditioningAudio, sourceSeconds: task.sourceSeconds,
      seed: task.seed, segmentIndex, resolution: task.resolution, aspectRatio: task.aspectRatio, customWidth: task.customWidth, customHeight: task.customHeight,
      steps: task.steps, accelerationModel: task.accelerationModel, sage: task.sage, spectrum: task.spectrum, turboLowVram: task.turboLowVram,
      performance: segment?.direction || `内部准备：保持人物身份和${task.kind === "speech" ? "自然待机" : "演唱准备"}状态，不加入正式可见内容` }) });
      const next: Phase = { status: "queued", promptId: result.promptId }; setTask((current) => !current ? current : segmentIndex === 0 ? { ...current, preroll: next, segments: current.segments.map((item) => ({ index: item.index, direction: item.direction, status: "waiting" })), assembly: undefined, finalMedia: undefined, finalSeconds: undefined, updatedAt: new Date().toISOString() } : { ...current, segments: current.segments.map((item) => item.index < segmentIndex ? item : item.index === segmentIndex ? { index: item.index, direction: item.direction, ...next } : { index: item.index, direction: item.direction, status: "waiting" }), assembly: undefined, finalMedia: undefined, finalSeconds: undefined, updatedAt: new Date().toISOString() });
    } catch (cause) { const message = cause instanceof Error ? cause.message : "提交失败"; setError(message); setTask((current) => !current ? current : segmentIndex === 0 ? { ...current, preroll: { status: "failed", error: message }, autoRun: false, updatedAt: new Date().toISOString() } : { ...current, segments: current.segments.map((item) => item.index === segmentIndex ? { ...item, status: "failed", error: message } : item), autoRun: false, updatedAt: new Date().toISOString() }); } finally { setBusy(false); }
  }
  async function submitAssembly() {
    if (!task || task.segments.some((segment) => segment.status !== "success")) return setError("所有可见段成功后才能合并"); if (!window.h3Desktop) return setError("最终成片恢复仅在PRISM H3桌面版中可用");
    setBusy(true); setError(""); setNotice(""); try { const result = await requestJson("/api/digital-human/assemble", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chainId: task.id, kind: task.kind, title: task.title, sourceSeconds: task.sourceSeconds, ...(isIndependentMusicTask(task) ? { independentMusic: true, transitionPolicy: task.transitionPolicy, vocalSilences: task.vocalSilences } : {}) }) });
      setTask((current) => current ? { ...current, assembly: { status: "queued", promptId: result.promptId }, updatedAt: new Date().toISOString() } : current); setNotice(isIndependentMusicTask(task) ? "正在硬切拼接独立镜头；成功后会逐段裁回原曲时间轴，再换回完整原曲。" : task.kind === "speech" && task.speechSource === "prompt" ? "正在合并模型画面并保留H3生成音轨。" : "正在合并模型画面；成功后会按源音频精确时长裁切并换回完整源音频。");
    } catch (cause) { const message = cause instanceof Error ? cause.message : "合并提交失败"; setError(message); setTask((current) => current ? { ...current, assembly: { status: "failed", error: message }, autoRun: false, updatedAt: new Date().toISOString() } : current); } finally { setBusy(false); }
  }

  return <section className="digital-human-workbench">
    <div className="section-heading"><div><span className="eyebrow">实验候选</span><h2>数字人</h2></div><span className="fixed-badge">灵活视觉素材 · 音乐 + 口播 · 独立音频工具</span></div>
    <p className="micro-warning">可用成品首帧，也可单独提供人物图、场景图或只用文字描述。音频口播按原声驱动并换回原声；文字口播由H3生成声音。LightX2V不用于Ref2VA数字人链路。</p>

    <div className="mode-selector"><button type="button" className={(task?.kind || kind) === "music" ? "active" : ""} onClick={() => chooseKind("music")}>音乐演唱</button><button type="button" className={(task?.kind || kind) === "speech" ? "active" : ""} onClick={() => chooseKind("speech")}>口播</button></div>

    <section className="digital-human-audio-tool"><div><strong>独立音乐工具</strong><span>无需生成视频，也不要求ComfyUI在线</span></div>
      <label>音乐文件<input type="file" accept="audio/wav,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/flac,audio/ogg" onChange={async (event) => { const file = event.target.files?.[0] || null; setToolAudio(file); setToolOutputs([]); try { const seconds = file ? await audioDuration(file) : 0; setToolDuration(seconds); setToolStart(0); setToolEnd(seconds); } catch (cause) { setToolError(cause instanceof Error ? cause.message : "无法读取音乐"); } }} /></label>
      {toolAudio && toolDuration > 0 && <><AudioTrimEditor file={toolAudio} duration={toolDuration} start={toolStart} end={toolEnd} onStartChange={setToolStart} onEndChange={setToolEnd} /><div className="parameter-grid audio-trim-numbers"><label>开始秒（精调）<input type="number" min={0} max={Math.max(0, toolEnd - 0.25)} step={0.01} value={toolStart} onChange={(event) => setToolStart(clampAudioTime(Number(event.target.value), 0, Math.max(0, toolEnd - 0.25)))} /></label><label>结束秒（精调）<input type="number" min={Math.min(toolDuration, toolStart + 0.25)} max={toolDuration} step={0.01} value={toolEnd} onChange={(event) => setToolEnd(clampAudioTime(Number(event.target.value), Math.min(toolDuration, toolStart + 0.25), toolDuration))} /></label><span>源音乐 {toolDuration.toFixed(3)} 秒</span></div></>}
      <div className="mode-selector"><button type="button" disabled={toolBusy || !toolAudio || !audioMediaReady} onClick={() => void runAudioTool(false)}>{toolBusy ? "处理中…" : "仅裁切音乐"}</button><button type="button" disabled={toolBusy || !toolAudio || !audioReady} onClick={() => void runAudioTool(true)}>{toolBusy ? "处理中…" : "裁切并分离人声/伴奏"}</button></div>
      {toolOutputs.length > 0 && <div className="audio-tool-results">{toolOutputs.map((media) => <article key={`${media.role}-${media.filename}`}><strong>{media.role === "mix" ? "裁切混音" : media.role === "vocals" ? "人声" : "伴奏"}</strong><span>{media.filename}</span>{media.role === "mix" && <button className="audio-use-button" disabled={toolBusy} onClick={() => void useToolMixAsSource()}>用于下方音乐参考</button>}<button onClick={() => void window.h3Desktop?.openMediaFile(media)}>播放</button><button onClick={() => void window.h3Desktop?.showMediaInFolder(media)}>打开位置</button></article>)}</div>}
      {toolNotice && <div className="feedback success">{toolNotice}</div>}{toolError && <div className="feedback error">{toolError}</div>}
    </section>

    {!task && <div className="digital-human-form">
      {kind === "speech" && <div className="mode-selector"><button type="button" className={speechSource === "audio" ? "active" : ""} onClick={() => setSpeechSource("audio")}>上传口播音频</button><button type="button" className={speechSource === "prompt" ? "active" : ""} onClick={() => setSpeechSource("prompt")}>手写台词/提示词</button></div>}
      <div className="mode-selector"><button type="button" className={!qualityMode ? "active" : ""} onClick={() => { setQualityMode(false); setAutoRun(false); }}>{kind === "music" ? "独立镜头（默认）" : "自定义实验路线"}</button><button type="button" className={qualityMode ? "active" : ""} onClick={() => { setQualityMode(true); setTransitionPolicy("none"); setVisualMode("first-frame"); setAccelerationModel("turbo4"); setSteps(6); setSage(false); setSpectrum(false); }}>{kind === "music" ? "旧连续实验" : "口型优先（复刻已验结构）"}</button></div>
      {!qualityMode && kind === "music" && <p className="micro-warning">默认不续接上一段视频：每个镜头独立生成、硬切拼接，再按原曲时间轴裁回。过渡镜头开关只决定是否加入合格的中段插镜。</p>}
      {qualityMode && <p className="micro-warning">{kind === "music" ? "历史兼容实验：成品首帧 · 单工作流内存续接 · Turbo 6步 · Sage/Spectrum关闭 · 固定胸像近景。它不是音乐数字人的默认路线。" : "口播质量优先路线：成品首帧 · 单工作流内存续接 · Turbo 6步 · Sage/Spectrum关闭 · 固定胸像近景。"}</p>}
      {kind === "music" && <section className="digital-human-phase transition-plan-option"><div><strong>自动插入过渡镜头（可选）</strong><span>主路线始终为独立镜头；只决定是否在中段人声空白加入插镜。</span></div><label><input type="checkbox" checked={transitionPolicy === "auto-cutaway-over-2p4s"} disabled={qualityMode} onChange={(event) => { const enabled = event.target.checked; setTransitionPolicy(enabled ? "auto-cutaway-over-2p4s" : "none"); setAutoRun(false); }} /> 仅对严格大于 2.4 秒的中段无人声区插入过渡镜头</label><p className="micro-warning">开场和收尾单独设计，不算自动插镜；背影最多一次，优先远景、中景、环境、道具、空镜或局部特写。无论开关状态，音乐主路线都不续接上一段视频。</p></section>}
      <label>任务名称<input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} /></label>
      <div className="mode-selector"><button type="button" className={visualMode === "first-frame" ? "active" : ""} onClick={() => setVisualMode("first-frame")}>成品首帧模式</button><button type="button" disabled={qualityMode} className={visualMode === "references" ? "active" : ""} onClick={() => setVisualMode("references")}>人物/场景参考{qualityMode ? "（实验路线）" : ""}</button></div>
      {visualMode === "first-frame" ? <label>成品首帧（人物已在场景中）<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFirstFrame(event.target.files?.[0] || null)} /></label> : <>
        <div className="digital-human-image-grid"><ImageDropPasteZone label="人物图片（可选）" hint="用于锁定人物身份、服装和外观" file={characterImage} onChange={setCharacterImage} onError={setError} /><ImageDropPasteZone label="场景图片（可选）" hint="用于锁定环境、布局和光线" file={sceneImage} onChange={setSceneImage} onError={setError} /></div>
        <label>人物文字描述（没有人物图时必填）<textarea value={characterDescription} onChange={(event) => setCharacterDescription(event.target.value)} placeholder="例如：30岁中国女性主持人，齐肩黑发，浅灰西装，正面胸像" /></label>
        <label>场景文字描述（没有场景图时必填）<textarea value={sceneDescription} onChange={(event) => setSceneDescription(event.target.value)} placeholder="例如：暖色书房，木质书架背景，柔和窗光，固定机位" /></label>
      </>}
      {needsAudio ? <label>{kind === "music" ? "完整音乐（自动分离人声，最终换回原曲）" : "完整口播音频（直接驱动口型，最终换回原声）"}{toolSelection ? <div className="selected-tool-audio"><strong>已使用上方处理结果</strong><span>{toolSelection.filename} · {toolSelection.sourceSeconds.toFixed(3)} 秒</span><button type="button" onClick={() => { setToolSelection(null); setDuration(0); }}>取消并重新选择</button></div> : <input type="file" accept="audio/wav,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/flac,audio/ogg" onChange={async (event) => { const file = event.target.files?.[0] || null; setSourceAudio(file); setToolSelection(null); try { setDuration(file ? await audioDuration(file) : 0); } catch (cause) { setError(cause instanceof Error ? cause.message : "无法读取音频"); } }} />}</label> : <><label>口播台词/提示词<textarea value={speechPrompt} onChange={(event) => setSpeechPrompt(event.target.value)} placeholder="直接写要说的话以及语气、停顿和镜头要求；系统会按句子分配到各段。" /></label><label>目标时长（秒）<input type="number" min={4} max={180} step={0.5} value={promptDuration} onChange={(event) => setPromptDuration(Number(event.target.value))} /></label></>}
      <div className="parameter-grid"><label>分辨率<select value={resolution} onChange={(event) => setResolution(event.target.value as ResolutionKey)}><option value="480p">480P</option><option value="720p">720P</option><option value="1080p">1080P</option><option value="custom">自定义</option></select></label><label>画幅<select value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value as AspectRatioKey)}><option>16:9</option><option>9:16</option><option>1:1</option><option>4:3</option><option>3:4</option></select></label>
        {resolution === "custom" && <><label>宽度<input type="number" min={256} step={16} value={customWidth} onChange={(event) => setCustomWidth(Number(event.target.value))} /></label><label>高度<input type="number" min={256} step={16} value={customHeight} onChange={(event) => setCustomHeight(Number(event.target.value))} /></label></>}
        <label>路线<select value={qualityMode ? "turbo4" : accelerationModel} disabled={qualityMode} onChange={(event) => { const next = event.target.value as DigitalHumanAcceleration; setAccelerationModel(next); if (next === "turbo4") { setSteps(6); setSpectrum(false); } }}><option value="none">原生</option><option value="turbo4" disabled={!turboReady}>Turbo v4</option></select></label><label>步数<input type="number" min={4} max={30} value={qualityMode || accelerationModel === "turbo4" ? 6 : steps} disabled={qualityMode || accelerationModel === "turbo4"} onChange={(event) => setSteps(Number(event.target.value))} />{(qualityMode || accelerationModel === "turbo4") && <small>Turbo固定6步</small>}</label><label>Seed<input type="number" min={0} max={4294967295} value={seed} onChange={(event) => setSeed(Number(event.target.value))} /></label></div>
      <div className="parameter-grid"><label><input type="checkbox" checked={qualityMode ? false : sage} disabled={qualityMode || !sageAvailable} onChange={(event) => { sageTouchedRef.current = true; setSage(event.target.checked); }} /> SageAttention{qualityMode ? "（质量路线关闭）" : "（可用时默认开启）"}</label><label><input type="checkbox" checked={qualityMode ? false : spectrum} disabled={qualityMode || !spectrumAvailable || accelerationModel !== "none"} onChange={(event) => setSpectrum(event.target.checked)} /> Spectrum{qualityMode ? "（质量路线关闭）" : "（仅原生）"}</label>{(qualityMode || accelerationModel === "turbo4") && <label><input type="checkbox" checked={turboLowVram} onChange={(event) => setTurboLowVram(event.target.checked)} /> Turbo低显存模式</label>}</div>
      <label className="auto-run-option"><input type="checkbox" checked={autoRun} disabled={kind === "music" && !qualityMode} onChange={(event) => setAutoRun(event.target.checked)} /> {kind === "music" && !qualityMode ? "独立音乐镜头需创建后手动确认开始" : qualityMode ? kind === "music" ? "创建后运行一次旧连续实验并合并成片" : "创建后运行一次口型优先路线并合并成片" : "创建后自动连续生成全部分段并合并成片"}</label>
      {plan && <p>目标时长 {effectiveDuration.toFixed(2)} 秒 · 预计 {plan.visibleSegments.length} 个可编辑分段。</p>}{blocked && <div className="feedback error">{blocked}</div>}
      <button className="generate-button" disabled={busy || Boolean(blocked)} onClick={() => void createTask()}>{busy ? busyStage || "正在创建…" : kind === "music" && !qualityMode ? "创建独立音乐镜头草稿" : autoRun ? "创建并开始连续生成" : "创建可编辑分段草稿"}</button>
    </div>}
      {task && <div className="digital-human-task"><div className="digital-human-task-summary"><strong>{task.title}</strong><span>{isIndependentMusicTask(task) ? task.transitionPolicy === "auto-cutaway-over-2p4s" ? "独立音乐镜头＋中段插镜" : "独立音乐镜头" : task.qualityMode ? task.kind === "music" ? "旧连续实验" : "口型优先已验证链" : "自定义实验路线"} · {task.kind === "speech" ? task.speechSource === "prompt" ? "文字口播" : "音频口播" : "音乐演唱"} · {task.visualMode === "first-frame" ? "成品首帧" : "人物/场景参考"} · {task.sourceSeconds.toFixed(2)} 秒 · {task.segments.length} 段 · {task.resolution}/{task.aspectRatio} · {task.accelerationModel === "none" ? "原生" : "Turbo"} {task.accelerationModel === "turbo4" ? 6 : task.steps}步</span>{isIndependentMusicTask(task) && task.autoRun ? <em>独立镜头生成中；失败即停止，不自动重试</em> : task.autoRun ? <em>{task.qualityMode ? "单工作流连续生成中；失败即停止，不自动重试" : "正在准备并连续生成；失败即停止，不自动重试"}</em> : (!taskStarted || task.transitionRun?.status === "waiting" || task.transitionRun?.status === "failed" || task.qualityRun?.status === "failed" || task.preroll.status === "failed") && <button className="generate-button" disabled={busy || Boolean(taskBlocked)} onClick={startTask}>{isIndependentMusicTask(task) ? task.transitionRun?.promptId ? "按修改重提整条独立镜头链" : "开始独立音乐镜头链" : task.qualityMode ? task.kind === "music" ? "开始旧连续实验" : "开始口型优先连续生成" : "开始连续生成全部分段并自动合并"}</button>}</div>
      {task.transitionPolicy === "auto-cutaway-over-2p4s" && <article className="digital-human-phase transition-plan-preview"><div><strong>独立过渡镜头分镜</strong><span>中段严格大于 2.4 秒才入选；开场和收尾不属于自动插镜规则。</span></div>{taskCutaways.length ? <ol>{taskCutaways.map((cutaway) => <li key={`${cutaway.startSeconds}-${cutaway.endSeconds}`}>过渡镜头 {cutaway.index}：{cutaway.startSeconds.toFixed(3)}–{cutaway.endSeconds.toFixed(3)} 秒（{cutaway.durationSeconds.toFixed(3)} 秒）· 待选环境、道具、空镜、远景或三分之四侧面；背影最多一次</li>)}</ol> : <p>未检测到严格大于 2.4 秒的中段无人声区；不会自动增加过渡镜头。</p>}<p className="micro-warning">开始后仅提交一次独立镜头模型任务：所有镜头各自从首段条件开始，不读取上一镜头潜变量；随后硬切拼接，并按原曲时间轴逐段裁回。</p></article>}
      {!taskStarted && <section className="digital-human-form"><div className="section-heading"><div><span className="eyebrow">开始前可修改</span><h3>生成参数</h3></div></div><div className="parameter-grid"><label>分辨率<select value={task.resolution} onChange={(event) => updateTaskSettings({ resolution: event.target.value as ResolutionKey })}><option value="480p">480P</option><option value="720p">720P</option><option value="1080p">1080P</option><option value="custom">自定义</option></select></label><label>画幅<select value={task.aspectRatio} onChange={(event) => updateTaskSettings({ aspectRatio: event.target.value as AspectRatioKey })}><option>16:9</option><option>9:16</option><option>1:1</option><option>4:3</option><option>3:4</option></select></label>{task.resolution === "custom" && <><label>宽度<input type="number" min={256} step={16} value={task.customWidth || 864} onChange={(event) => updateTaskSettings({ customWidth: Number(event.target.value) })} /></label><label>高度<input type="number" min={256} step={16} value={task.customHeight || 480} onChange={(event) => updateTaskSettings({ customHeight: Number(event.target.value) })} /></label></>}<label>路线<select value={task.accelerationModel} onChange={(event) => updateTaskSettings({ accelerationModel: event.target.value as DigitalHumanAcceleration })}><option value="none">原生</option><option value="turbo4" disabled={!turboReady}>Turbo v4</option></select></label><label>步数<input type="number" min={4} max={30} value={task.accelerationModel === "turbo4" ? 6 : task.steps} disabled={task.accelerationModel === "turbo4"} onChange={(event) => updateTaskSettings({ steps: Number(event.target.value) })} />{task.accelerationModel === "turbo4" && <small>Turbo固定6步</small>}</label><label>Seed<input type="number" min={0} max={4294967295} value={task.seed} onChange={(event) => updateTaskSettings({ seed: Number(event.target.value) })} /></label></div><div className="parameter-grid"><label><input type="checkbox" checked={task.sage} disabled={!sageAvailable} onChange={(event) => updateTaskSettings({ sage: event.target.checked })} /> SageAttention（可用时默认开启）</label><label><input type="checkbox" checked={task.spectrum} disabled={!spectrumAvailable || task.accelerationModel !== "none"} onChange={(event) => updateTaskSettings({ spectrum: event.target.checked })} /> Spectrum（仅原生）</label>{task.accelerationModel === "turbo4" && <label><input type="checkbox" checked={task.turboLowVram} onChange={(event) => updateTaskSettings({ turboLowVram: event.target.checked })} /> Turbo低显存模式</label>}</div>{taskBlocked && <div className="feedback error">{taskBlocked}</div>}</section>}
      {task.preroll.status === "failed" && <div className="feedback error">任务准备失败：{task.preroll.error || "后端任务未成功完成"}</div>}
      {task.segments.map((segment) => <article className="digital-human-phase segment" key={segment.index}><div><strong>{segment.role ? `${segment.role === "opening" ? "开场" : segment.role === "singing" ? "演唱" : segment.role === "cutaway" ? "插镜" : "收尾"} S${String(segment.index).padStart(2, "0")}` : `S${String(segment.index).padStart(2, "0")}`}</strong><span>{isIndependentMusicTask(task) ? `独立镜头 · 原曲 ${segment.sourceStartSeconds?.toFixed(3)}–${segment.sourceEndSeconds?.toFixed(3)} 秒；修改后需确认重提整条独立镜头链。` : task.qualityMode ? "口型优先路线由同一工作流连续生成全部段，当前冻结逐段修改。" : "每段均可修改；修改保留前段并重置本段及后续依赖。"}</span></div><em className={`status-${segment.status}`}>{segment.status}</em><textarea value={segment.direction} disabled={task.qualityMode || segment.status === "queued" || segment.status === "processing"} onChange={(event) => updateSegment(segment.index, event.target.value)} aria-label={`S${segment.index} 表演、台词和镜头说明`} />{!segment.reviewMedia && (segment.preview?.status === "queued" || segment.preview?.status === "processing") && <div className="feedback">本段模型已完成，正在解码S{String(segment.index).padStart(2, "0")}审片窗口，不会重跑模型…</div>}{!segment.reviewMedia && segment.preview?.status === "failed" && <div className="feedback error">本段视频已生成，但审片窗口准备失败：{segment.preview.error || "未知错误"}<button type="button" disabled={busy} onClick={() => void submitSegmentPreview(segment.index)}>重新生成本段预览</button></div>}{segment.reviewMedia && <div className="digital-human-segment-review"><video controls preload="metadata" src={mediaUrl(segment.reviewMedia)} /><div><span>本段时间 {segment.reviewStartSeconds?.toFixed(3)}–{((segment.reviewStartSeconds || 0) + (segment.reviewSeconds || 0)).toFixed(3)} 秒 · 保留对应源音频</span><div className="segment-review-actions"><button type="button" className={segment.reviewStatus === "passed" ? "active" : ""} onClick={() => setSegmentReview(segment.index, "passed")}>口型正常</button><button type="button" className={segment.reviewStatus === "lip-sync-issue" ? "active issue" : ""} onClick={() => setSegmentReview(segment.index, "lip-sync-issue")}>口型有问题</button></div></div></div>}{segment.error && <p className="feedback error">{segment.error}</p>}{!task.qualityMode && !isIndependentMusicTask(task) && !task.autoRun && task.preroll.status === "success" && <button disabled={busy || segment.status === "queued" || segment.status === "processing"} onClick={() => void submitPhase(segment.index)}>{segment.status === "success" ? "按当前说明重提本段" : segment.status === "failed" ? "修改后重提本段" : "提交本段"}</button>}</article>)}
      {task.segments.every((segment) => segment.status === "success") && !task.finalMedia && <article className="digital-human-phase"><div><strong>合并最终成片</strong><span>{task.segments.some((segment) => !segment.reviewMedia && segment.preview?.status !== "failed") ? "正在准备分段审片窗口，全部出现后再合并。" : task.kind === "speech" && task.speechSource === "prompt" ? "保留H3生成的口播声音。" : "裁到源音频精确时长并换回完整源音频。"}</span></div><em className={`status-${task.assembly?.status || "waiting"}`}>{task.assembly?.status || "waiting"}</em><button disabled={busy || task.assembly?.status === "queued" || task.assembly?.status === "processing" || task.segments.some((segment) => !segment.reviewMedia && segment.preview?.status !== "failed")} onClick={() => void submitAssembly()}>{task.assembly?.status === "failed" ? "重新合并" : task.assembly?.status === "processing" ? "正在处理成片…" : "合并最终成片"}</button>{task.assembly?.error && <p className="feedback error">{task.assembly.error}</p>}</article>}
      {reviewBusy && <div className="feedback">正在生成S01起的分段审片窗口，不会重跑模型…</div>}{reviewError && <div className="feedback error">分段审片准备失败：{reviewError}</div>}{task.finalMedia && <article className="digital-human-phase"><div><strong>最终成片</strong><span>{task.finalMedia.filename} · {task.finalSeconds?.toFixed(3)} 秒</span></div><em className="status-success">success</em><button onClick={() => void window.h3Desktop?.openMediaFile(task.finalMedia!)}>播放成片</button></article>}{notice && <div className="feedback success">{notice}</div>}{!task.preroll.promptId && !task.transitionRun?.promptId && <button type="button" onClick={() => { setTask(null); setNotice(""); setError(""); }}>放弃当前草稿并新建任务</button>}</div>}
    {task?.finalMedia && <button type="button" className="generate-button" onClick={() => { setTask(null); setQualityMode(true); setVisualMode("first-frame"); setAccelerationModel("turbo4"); setSteps(6); setSage(false); setSpectrum(false); setNotice(""); setError(""); }}>新建口型优先任务</button>}
    {error && <div className="feedback error">{error}</div>}
  </section>;
}

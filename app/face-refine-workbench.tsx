"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Item = { promptId: string; state: string; error: string; startedAt: number; title: string; source: string; denoise: number; seed: number; filename: string; subfolder: string; type: string };
type Readiness = { available: boolean; missing: string[]; backend: string; items: Item[] };
export type FaceSource = { url: string; filename: string; requestId: number };

const initialPrompt = `角色资产参考：上传的人物参考图，用于锁定身份。
动作参考：上传的原视频，用于锁定动作时序。
建议时长：跟随原视频。

基础设定
人物身份以参考图为准，服装与场景沿用原视频。

声音总则
保留原视频音轨，无新增背景音乐、对白或旁白。

氛围、画质与摄影风格
沿用原视频光照、肤色与摄影风格，呈现自然皮肤质感与清晰五官。

画面内容与镜头执行
镜头基准：沿用输入人脸裁切视频的视角与运动。
全段：人物按照原视频时序保持头部朝向、眼神、表情和嘴部动作，完善眼睛、鼻梁与嘴部细节，面部位置跟随原视频。

负面词
身份漂移，五官变形，表情突变，口型错位，塑料皮肤，面部闪烁，边缘接缝。`;

function media(item: Pick<Item, "filename" | "subfolder" | "type">) {
  return `/api/media?${new URLSearchParams(item)}`;
}

function inputMedia(source: string) {
  const parts = source.split("/");
  return media({ filename: parts.pop() || "", subfolder: parts.join("/"), type: "input" });
}

export default function FaceRefineWorkbench({ source, onQueued }: { source: FaceSource | null; onQueued: (promptId: string) => void }) {
  const [video, setVideo] = useState<File | null>(null);
  const [identity, setIdentity] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [identityUrl, setIdentityUrl] = useState("");
  const [prompt, setPrompt] = useState(initialPrompt);
  const [denoise, setDenoise] = useState(0.4);
  const [seed, setSeed] = useState(42);
  const [ready, setReady] = useState<Readiness | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<Record<string, string>>({});
  const busyRef = useRef(false);
  const backendRef = useRef("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/face-refine", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "无法连接后端");
      setReady(data); setConnectionError("");
      const key = `prism-face-refine-history:${data.backend}`;
      let stored: Item[] = [];
      try { const parsed = JSON.parse(localStorage.getItem(key) || "[]"); if (Array.isArray(parsed)) stored = parsed; } catch { /* Current backend history remains usable. */ }
      const merged = new Map<string, Item>(stored.map(item => [item.promptId, { ...item, state: ["pending", "running"].includes(item.state) ? "unknown" : item.state }]));
      for (const item of data.items as Item[]) merged.set(item.promptId, item);
      const next = [...merged.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 200);
      backendRef.current = data.backend;
      setItems(next);
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Storage quota does not affect submission. */ }
    } catch (failure) { setConnectionError(failure instanceof Error ? failure.message : "无法连接后端"); setReady(null); }
  }, []);

  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 5000); return () => clearInterval(timer); }, [refresh]);
  useEffect(() => {
    const events = new EventSource("/api/progress");
    const nodes: Record<string, string> = {};
    const stages: Record<string, string> = { "1": "读取原视频", "3": "跟踪并裁切人脸", "10": "编码人物参考", "11": "编码原视频", "12": "锁定原音轨", "18": "人脸采样", "19": "解码人脸", "20": "融合回原画面", "21": "合成视频", "22": "保存结果" };
    events.onmessage = event => {
      try {
        const { type, data } = JSON.parse(event.data);
        if (!data?.prompt_id) return;
        if (type === "executing") {
          nodes[data.prompt_id] = String(data.node || "");
          setProgress(current => ({ ...current, [data.prompt_id]: data.node ? stages[String(data.node)] || "正在准备模型" : "正在登记结果" }));
        } else if (type === "progress" && (String(data.node || nodes[data.prompt_id]) === "18") && Number(data.max) > 0) {
          setProgress(current => ({ ...current, [data.prompt_id]: `人脸采样 ${Number(data.value)} / ${Number(data.max)} 步` }));
        }
      } catch { /* Queue polling supplies state if progress is unavailable. */ }
    };
    return () => events.close();
  }, []);
  useEffect(() => { if (!video) { setVideoUrl(""); return; } const url = URL.createObjectURL(video); setVideoUrl(url); return () => URL.revokeObjectURL(url); }, [video]);
  useEffect(() => { if (!identity) { setIdentityUrl(""); return; } const url = URL.createObjectURL(identity); setIdentityUrl(url); return () => URL.revokeObjectURL(url); }, [identity]);
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    setMessage("正在读取历史视频…");
    void fetch(source.url, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("历史视频读取失败");
      const blob = await response.blob();
      if (blob.size > 250 * 1024 * 1024) throw new Error("视频不能超过 250MB");
      if (!controller.signal.aborted) { setVideo(new File([blob], source.filename, { type: blob.type || "video/mp4" })); setMessage("历史视频已就绪，请选择人物参考图"); }
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [source]);

  function choose(file: File | undefined, kind: "video" | "image") {
    if (!file) return;
    const allowed = kind === "video" ? /\.(mp4|mov|webm|mkv)$/i : /\.(png|jpe?g|webp)$/i;
    if (!allowed.test(file.name) || file.size > (kind === "video" ? 250 : 50) * 1024 * 1024) { setError(kind === "video" ? "请选择 250MB 以内的 MP4、MOV、WEBM 或 MKV 视频" : "请选择 50MB 以内的 PNG、JPG 或 WEBP 图片"); return; }
    setError(""); kind === "video" ? setVideo(file) : setIdentity(file);
  }

  async function submit() {
    if (!video || !identity || !ready?.available || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(""); setMessage("正在上传素材…");
    try {
      const upload = async (file: File, kind: string) => {
        const form = new FormData(); form.append("file", file); form.append("kind", kind);
        const response = await fetch("/api/upload", { method: "POST", body: form });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || "素材上传失败");
        return result.stored;
      };
      const storedVideo = await upload(video, "video");
      const storedImage = await upload(identity, "image");
      setMessage("正在提交精修任务…");
      const response = await fetch("/api/face-refine", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ video: storedVideo, image: storedImage, prompt, denoise, seed, title: video.name }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "提交失败，请检查队列状态");
      onQueued(result.promptId);
      setMessage(`精修任务已提交 · ${result.promptId}`);
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "精修提交失败"); setMessage(""); }
    finally { busyRef.current = false; setBusy(false); }
  }

  async function cancel(item: Item) {
    if (busyRef.current || !window.confirm("确认取消这条人脸精修任务？")) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const response = await fetch("/api/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: item.state === "pending" ? "cancel-pending" : "interrupt", promptId: item.promptId }) });
      const result = await response.json();
      if (!response.ok || !result.confirmed) throw new Error(result.error || "取消状态待确认");
      const next = items.map(value => value.promptId === item.promptId ? { ...value, state: "error", error: "已取消" } : value);
      try { localStorage.setItem(`prism-face-refine-history:${backendRef.current}`, JSON.stringify(next)); } catch { /* Read-back follows. */ }
      setItems(next); setMessage("任务已取消"); await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "取消失败"); }
    finally { busyRef.current = false; setBusy(false); }
  }

  return <div className="upscale-workspace face-refine-workspace">
    <section className="upscale-panel">
      <div className="section-heading"><div><h2>人脸精修 <small>Face Refine · 实验</small></h2><p>对已有视频中的主要人脸进行局部精修，生成独立结果，沿用原片尺寸、帧率与音轨。</p></div></div>
      <p className="control-help">适合单人短镜头。当前参数已在 12GB 显卡试用；表情和口型可能变化，8GB、多人及复杂遮挡尚待验证。</p>
      <div className="face-refine-inputs">
        <div><label htmlFor="face-video">原视频</label><input id="face-video" type="file" accept=".mp4,.mov,.webm,.mkv" disabled={busy} onChange={event => choose(event.target.files?.[0], "video")} /><small>{video?.name || "最大 250MB"}</small>{videoUrl && <video controls preload="metadata" src={videoUrl} />}</div>
        <div><label htmlFor="face-identity">人物参考图</label><input id="face-identity" type="file" accept=".png,.jpg,.jpeg,.webp" disabled={busy} onChange={event => choose(event.target.files?.[0], "image")} /><small>使用同一人物的清晰面部图，或从原片截取 · 最大 50MB</small>{identityUrl && <img src={identityUrl} alt="人物身份参考" />}</div>
      </div>
      <div className="face-refine-parameters"><label htmlFor="face-denoise">重绘强度 <strong>{denoise.toFixed(2)}</strong><input id="face-denoise" type="range" min="0.1" max="0.6" step="0.05" value={denoise} disabled={busy} onChange={event => setDenoise(Number(event.target.value))} /><small>默认 0.40；越高改动越明显。</small></label><label htmlFor="face-seed">随机种子<input id="face-seed" type="number" min="0" max={Number.MAX_SAFE_INTEGER} value={seed} disabled={busy} onChange={event => setSeed(Number(event.target.value))} /><small>8 步采样 · 512×512 人脸区域</small></label></div>
      <details><summary>精修提示词</summary><textarea aria-label="精修提示词" id="face-prompt" rows={16} maxLength={12000} value={prompt} disabled={busy} onChange={event => setPrompt(event.target.value)} /></details>
      <div className="face-refine-readiness" role="status">{connectionError ? `后端连接失败：${connectionError}` : !ready ? "正在检测后端…" : ready.available ? "人脸精修组件已就绪" : `当前后端缺少：${ready.missing.join("、")}`}</div>
      {error && <p role="alert" className="face-refine-error">{error}</p>}{message && <p role="status">{message}</p>}
      <button className="generate-button" disabled={busy || !ready?.available || !video || !identity || !prompt.trim() || !Number.isSafeInteger(seed) || seed < 0} onClick={() => void submit()}>{busy ? "正在处理…" : "提交人脸精修"}</button>
    </section>
    <section className="upscale-panel"><div className="section-heading"><h2>精修历史</h2><button type="button" onClick={() => void refresh()}>刷新状态</button></div>
      {items.length ? <div className="history-card-grid">{items.map(item => <article className="history-card" key={item.promptId}><div className="history-card-body"><strong>{item.title}</strong><p>{({ pending: "排队等待", running: "正在精修", success: "已完成", error: "失败 / 已取消", unknown: "后端未返回完成记录，请检查日志" } as Record<string, string>)[item.state]}</p><small>{item.state === "running" && progress[item.promptId] ? `${progress[item.promptId]} · ` : ""}强度 {item.denoise} · 种子 {item.seed}</small>{item.error && <p role="alert">{item.error}</p>}{["pending", "running"].includes(item.state) && <button disabled={busy} onClick={() => void cancel(item)}>取消任务</button>}</div>{item.state === "success" && <><div className="face-refine-comparison"><figure><figcaption>原片</figcaption><video controls preload="metadata" src={inputMedia(item.source)} /></figure><figure><figcaption>精修结果</figcaption><video controls preload="metadata" src={media(item)} /></figure></div><div className="history-card-body"><a href={media(item)} download={item.filename}>下载精修视频</a></div></>}</article>)}</div> : <div className="empty-history"><strong>还没有精修任务</strong><span>选择原视频和人物参考图后提交，完成后可预览和下载。</span></div>}
    </section>
  </div>;
}

export type H3Progress = {
  promptId: string; phase: string; percent?: number; step?: number; totalSteps?: number;
  nodeId?: string; startedAt: number; updatedAt: number; state: "running" | "failed" | "cancelled" | "finishing";
  error?: string;
};

export function reduceH3Progress(previous: H3Progress | undefined, message: { type?: string; data?: Record<string, unknown> }, now = Date.now()): H3Progress | undefined {
  const data = message.data || {};
  if (typeof data.prompt_id !== "string" || !data.prompt_id) return undefined;
  const current = previous?.promptId === data.prompt_id ? previous : undefined;
  const next: H3Progress = { ...current, promptId: data.prompt_id, phase: current?.phase || "正在启动生成", state: "running", startedAt: current?.startedAt || now, updatedAt: now };
  const node = data.node == null ? "" : String(data.node);
  if (message.type === "execution_start") return { ...next, phase: "正在启动生成", percent: 6, startedAt: now };
  if (message.type === "execution_interrupted") return { ...next, state: "cancelled", phase: "已取消", error: "任务已在 PRISM H3 工作台取消。" };
  if (message.type === "execution_error") return { ...next, state: "failed", phase: "生成失败", error: String(data.exception_message || "视频生成失败。") };
  if (message.type === "execution_success" || (message.type === "executing" && !node)) return { ...next, state: "finishing", phase: "正在登记生成结果", percent: 99 };
  if (message.type === "executing") {
    if (/^person_\d+_\d+$/.test(node)) return { ...next, nodeId:node, phase:node.endsWith('_18') ? '精修：人脸采样中' : node.endsWith('_22') ? '精修：保存结果' : '精修：处理人脸与参考', percent:undefined, step:undefined, totalSteps:undefined };
    if (node.startsWith("face_")) return { ...next, nodeId: node, phase: node === "face_18" ? "精修：人脸采样中" : node === "face_22" ? "精修：保存结果" : "精修：处理人脸与参考", percent: 99 };
    const stages: Array<[string[], string, number]> = [
      [["5", "8", "9", "10"], "正在加载模型", 8],
      [["18", "19", "20", "21", "22", "23", "24", "25", "26"], "正在读取参考图", 11],
      [["2", "3", "4", "6", "7", "11", "12", "31"], "正在准备采样", 14],
      [["13"], "视频采样中", 15], [["14", "15"], "正在解码视频", 82],
      [["30"], "正在裁切画面", 86], [["32"], "RTX 视频超分中", 88],
      [["16"], "正在合成视频", 97], [["17"], "正在保存视频", 99],
    ];
    const stage = stages.find(([ids]) => ids.includes(node));
    return { ...next, nodeId: node, phase: stage?.[1] || "正在处理", percent: stage?.[2] };
  }
  if (message.type === "progress") {
    const value = Number(data.value), max = Number(data.max);
    if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return undefined;
    const nodeId = node || current?.nodeId;
    const ratio = Math.min(1, Math.max(0, value / max));
    if (/^person_\d+_\d+$/.test(nodeId || '')) return { ...next, nodeId, phase:nodeId?.endsWith('_18') ? '精修：人脸采样中' : current?.phase || '精修：处理人脸与参考', percent:Math.round(ratio*100), step:nodeId?.endsWith('_18') ? value : undefined, totalSteps:nodeId?.endsWith('_18') ? max : undefined };
    if (nodeId === "face_18") return { ...next, nodeId, phase: "精修：人脸采样中", step: value, totalSteps: max, percent: 99 };
    if (nodeId === "13") return { ...next, nodeId, phase: "视频采样中", step: value, totalSteps: max, percent: Math.round(15 + ratio * 65) };
    if (nodeId === "32") return { ...next, nodeId, phase: "RTX 视频超分中", percent: Math.round(88 + ratio * 8) };
    return { ...next, nodeId, phase: "正在处理", percent: undefined };
  }
  return undefined;
}

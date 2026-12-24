export const CREATIVITY_MODES = new Set(["faithful", "balanced", "free"]);

export function extractSourceEvents(input) {
  const events = String(input || "")
    .split(/[，,；;。！？!?\n]+/u)
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 12);
  if (events.length === 0) throw new Error("无法从输入中提取事件链，请补充具体事件。 ");
  return events;
}

function formatSecond(value) {
  const safe = Math.max(0, Number(value));
  const minutes = Math.floor(safe / 60);
  const seconds = safe - minutes * 60;
  const formatted = Number.isInteger(seconds) ? String(seconds).padStart(2, "0") : seconds.toFixed(1).padStart(4, "0");
  return `${String(minutes).padStart(2, "0")}:${formatted}`;
}

export function allocateTimeRanges(durationSeconds, count) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration < 1 || duration > 300) throw new Error("目标时长必须在1到300秒之间。");
  if (!Number.isInteger(count) || count < 1 || count > 12) throw new Error("事件数量必须在1到12之间。");
  return Array.from({ length: count }, (_, index) => {
    const start = index * duration / count;
    const end = (index + 1) * duration / count;
    return `${formatSecond(start)}–${formatSecond(end)}`;
  });
}

function requireText(value, name) {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${name}不能为空。`);
  return value.trim();
}

export function validateAndFinalizeOutline(content, { sourceEvents, creativity, durationSeconds }) {
  if (!CREATIVITY_MODES.has(creativity)) throw new Error("未知创作强度。");
  if (!content || typeof content !== "object" || Array.isArray(content)) throw new Error("模型没有返回有效概要对象。");
  if (!Array.isArray(content.source_event_chain) || content.source_event_chain.length !== sourceEvents.length) {
    throw new Error("事件链数量发生变化，已拒绝本次结果。");
  }
  for (let index = 0; index < sourceEvents.length; index += 1) {
    if (content.source_event_chain[index] !== sourceEvents[index]) {
      throw new Error(`第${index + 1}个事件没有按原文保留，已拒绝本次结果。`);
    }
  }
  if (!Array.isArray(content.beat_expansions) || content.beat_expansions.length !== sourceEvents.length) {
    throw new Error("逐事件扩写数量与原始事件链不一致，已拒绝本次结果。");
  }
  const expansions = content.beat_expansions.map((value, index) => requireText(value, `第${index + 1}段扩写`));
  if (!Array.isArray(content.added_elements)) throw new Error("缺少新增元素声明。");
  if (creativity === "faithful" && content.added_elements.length !== 0) {
    throw new Error("忠实扩写不允许新增重大事件，已拒绝本次结果。");
  }
  const ranges = allocateTimeRanges(durationSeconds, sourceEvents.length);
  return {
    title: requireText(content.title, "标题"),
    logline: requireText(content.logline, "一句话概要"),
    theme: requireText(content.theme, "主题"),
    duration_seconds: Number(durationSeconds),
    creativity,
    characters: Array.isArray(content.characters) ? content.characters.map((value, index) => requireText(value, `人物${index + 1}`)) : [],
    source_event_chain: [...sourceEvents],
    beats: sourceEvents.map((event, index) => ({
      beat_no: index + 1,
      time_range: ranges[index],
      source_event: event,
      expansion: expansions[index],
    })),
    ending: requireText(content.ending, "结尾"),
    added_elements: content.added_elements.map((value, index) => requireText(value, `新增元素${index + 1}`)),
  };
}

const creativityLabels = {
  faithful: "忠实扩写",
  balanced: "适度创作",
  free: "自由创作",
};

export function formatOutlineReadable(outline) {
  const lines = [
    `《${outline.title}》`,
    "",
    `创作强度：${creativityLabels[outline.creativity]}`,
    `目标时长：${outline.duration_seconds}秒`,
    `一句话概要：${outline.logline}`,
    `主题：${outline.theme}`,
    "",
    "人物：",
    ...outline.characters.map((value) => `- ${value}`),
    "",
    "事件节奏：",
    ...outline.beats.flatMap((beat) => [
      `${beat.time_range}｜${beat.source_event}`,
      `  ${beat.expansion}`,
    ]),
    "",
    `结尾：${outline.ending}`,
    `新增元素：${outline.added_elements.length ? outline.added_elements.join("；") : "无"}`,
  ];
  return lines.join("\n");
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function finiteNonNegativeNumber(value: unknown, fallback = 0) {
  const number = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim()
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function normalizeReference(value: unknown) {
  if (!isRecord(value) || typeof value.filename !== "string" || !value.filename.trim()) return null;
  return {
    ...value,
    filename: value.filename,
    subfolder: typeof value.subfolder === "string" ? value.subfolder : "",
    type: value.type === "asset" ? "asset" : "input",
    label: typeof value.label === "string" && value.label.trim() ? value.label : "参考素材",
    kind: value.kind === "video" || value.kind === "audio" ? value.kind : "image",
  };
}

function normalizeOutputVariant(value: unknown) {
  if (!isRecord(value) || typeof value.filename !== "string" || !value.filename.trim()) return null;
  return {
    ...value,
    role: value.role === "first-pass" || value.role === "second-pass" ? value.role : "final",
    label: typeof value.label === "string" && value.label.trim() ? value.label : "生成结果",
    filename: value.filename,
    subfolder: typeof value.subfolder === "string" ? value.subfolder : "",
    type: typeof value.type === "string" && value.type ? value.type : "output",
  };
}

export function historyDurationSeconds(seconds: unknown, frames?: unknown) {
  const normalizedFrames = finiteNonNegativeNumber(frames);
  return finiteNonNegativeNumber(seconds, normalizedFrames > 0 ? normalizedFrames / 24 : 0);
}

export function normalizeHistoryRecord(value: unknown): JsonRecord | null {
  if (!isRecord(value) || typeof value.promptId !== "string" || !value.promptId.trim()) return null;
  const frames = finiteNonNegativeNumber(value.frames);
  return {
    ...value,
    promptId: value.promptId,
    startedAt: finiteNonNegativeNumber(value.startedAt),
    completedAt: finiteNonNegativeNumber(value.completedAt),
    width: finiteNonNegativeNumber(value.width),
    height: finiteNonNegativeNumber(value.height),
    frames,
    seconds: historyDurationSeconds(value.seconds, frames),
    references: Array.isArray(value.references)
      ? value.references.map(normalizeReference).filter((item) => item !== null)
      : [],
    outputVariants: Array.isArray(value.outputVariants)
      ? value.outputVariants.map(normalizeOutputVariant).filter((item) => item !== null)
      : [],
  };
}

export function normalizeHistoryRecords(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map(normalizeHistoryRecord).filter((item) => item !== null);
}

export function paginateHistoryItems<T>(items: T[], requestedPage: number, pageSize: number) {
  const safePageSize = Math.max(1, Math.floor(pageSize) || 1);
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage) || 1));
  const start = (page - 1) * safePageSize;
  return { page, totalPages, items: items.slice(start, start + safePageSize) };
}

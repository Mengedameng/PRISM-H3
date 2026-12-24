export type LongVideoHistoryValue = {
  outputs?: Record<string, { images?: Array<{ filename?: string; subfolder?: string; type?: string }> }>;
  status?: { status_str?: string; completed?: boolean; messages?: Array<[string, { exception_message?: string }?]> };
};

type QueueSnapshot = { queue_running?: unknown[][]; queue_pending?: unknown[][] };

type StatusDependencies = {
  readHistory: (promptId: string) => Promise<LongVideoHistoryValue | undefined>;
  readQueue: () => Promise<QueueSnapshot>;
};

function fromHistory(value: LongVideoHistoryValue) {
  const error = value.status?.messages?.find((entry) => entry?.[0] === "execution_error")?.[1]?.exception_message || "";
  const media = Object.values(value.outputs || {}).flatMap((output) => output.images || [])[0];
  const completed = Boolean(value.status?.completed);
  return {
    status: error ? "error" : completed ? "success" : value.status?.status_str || "running",
    completed,
    error,
    media: media?.filename ? { filename: media.filename, subfolder: media.subfolder || "", type: media.type || "output" } : null,
  };
}

function queueContains(queue: QueueSnapshot, promptId: string) {
  return [...(queue.queue_running || []), ...(queue.queue_pending || [])].some((item) => item?.[1] === promptId);
}

export async function resolveLongVideoStatus(promptId: string, dependencies: StatusDependencies) {
  const firstHistory = await dependencies.readHistory(promptId);
  if (firstHistory) return fromHistory(firstHistory);

  const queue = await dependencies.readQueue();
  if (queueContains(queue, promptId)) return { status: "running", completed: false, error: "", media: null };

  // The task may finish between the first history read and the queue read.
  // Re-reading history prevents combining two snapshots from different moments into a false "missing" result.
  const confirmedHistory = await dependencies.readHistory(promptId);
  if (confirmedHistory) return fromHistory(confirmedHistory);

  return { status: "missing", completed: false, error: "", media: null };
}

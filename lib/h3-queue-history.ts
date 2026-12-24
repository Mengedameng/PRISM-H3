export const ORPHANED_QUEUE_GRACE_MS = 15_000;

type QueueHistoryState = {
  promptId: string;
  status: string;
  completed: boolean;
  startedAt: number;
  completedAt: number;
  error: string;
};

type QueueHistorySnapshot = {
  runningPromptIds: Iterable<string>;
  pendingPromptIds: Iterable<string>;
  backendHistoryPromptIds: Iterable<string>;
  backendHistoryAvailable?: boolean;
  now?: number;
  orphanGraceMs?: number;
};

export function reconcileQueueHistory<T extends QueueHistoryState>(
  items: T[],
  snapshot: QueueHistorySnapshot,
) {
  const runningPromptIds = new Set(snapshot.runningPromptIds);
  const pendingPromptIds = new Set(snapshot.pendingPromptIds);
  const backendHistoryPromptIds = new Set(snapshot.backendHistoryPromptIds);
  const backendHistoryAvailable = snapshot.backendHistoryAvailable ?? true;
  const now = snapshot.now ?? Date.now();
  const orphanGraceMs = snapshot.orphanGraceMs ?? ORPHANED_QUEUE_GRACE_MS;

  return items.map((item): T => {
    if (backendHistoryPromptIds.has(item.promptId) || item.completed || item.status === "cancelled") return item;
    if (runningPromptIds.has(item.promptId)) {
      return { ...item, status: "running", completed: false, completedAt: 0, error: "" };
    }
    if (pendingPromptIds.has(item.promptId)) {
      return { ...item, status: "queued", completed: false, completedAt: 0, error: "" };
    }
    if (backendHistoryAvailable && (item.status === "queued" || item.status === "running") && now - item.startedAt >= orphanGraceMs) {
      return {
        ...item,
        status: "error",
        completed: true,
        completedAt: now,
        error: "任务已不在后端队列，可能已被取消或后端曾重启；该任务不会自动重试，可删除记录后重新提交。",
      };
    }
    return item;
  });
}

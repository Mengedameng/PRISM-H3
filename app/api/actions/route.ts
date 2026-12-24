import { comfyFetch, jsonError } from "@/lib/comfy";

function queuePromptIds(queue: unknown, key: "queue_running" | "queue_pending") {
  const value = queue && typeof queue === "object" ? (queue as Record<string, unknown>)[key] : null;
  const items = Array.isArray(value) ? [...value] : [];
  if (key === "queue_pending") {
    items.sort((left, right) => {
      const leftPriority = Array.isArray(left) && typeof left[0] === "number" ? left[0] : Number.MAX_SAFE_INTEGER;
      const rightPriority = Array.isArray(right) && typeof right[0] === "number" ? right[0] : Number.MAX_SAFE_INTEGER;
      return leftPriority - rightPriority;
    });
  }
  return items.length
    ? items.flatMap((item) => Array.isArray(item) && typeof item[1] === "string" ? [item[1]] : [])
    : [];
}

function samePromptIds(left: string[], right: string[]) {
  return left.length === right.length && left.every((promptId, index) => promptId === right[index]);
}

async function readQueue() {
  const response = await comfyFetch("/queue");
  return response.json();
}

async function waitForQueueExit(promptIds: string[], timeoutMs = 20_000) {
  const targets = new Set(promptIds);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const current = await readQueue();
    const active = new Set([
      ...queuePromptIds(current, "queue_running"),
      ...queuePromptIds(current, "queue_pending"),
    ]);
    const remainingPromptIds = [...targets].filter((promptId) => active.has(promptId));
    if (remainingPromptIds.length === 0) return [];
  }
  const current = await readQueue();
  const active = new Set([
    ...queuePromptIds(current, "queue_running"),
    ...queuePromptIds(current, "queue_pending"),
  ]);
  return [...targets].filter((promptId) => active.has(promptId));
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (body.action === "interrupt") {
      const promptId = typeof body.promptId === "string" ? body.promptId.trim() : "";
      if (!promptId) return Response.json({ ok: false, error: "缺少正在运行的任务编号" }, { status: 400 });
      const before = await readQueue();
      if (!queuePromptIds(before, "queue_running").includes(promptId)) {
        return Response.json({ ok: false, error: "该任务已不在运行队列，请刷新状态" }, { status: 409 });
      }
      await comfyFetch("/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt_id: promptId }),
      });
      const remainingPromptIds = await waitForQueueExit([promptId]);
      if (remainingPromptIds.length === 0) return Response.json({ ok: true, confirmed: true, promptId });
      return Response.json({ ok: false, confirmed: false, error: "后端已收到取消请求，但任务尚未退出；状态确认前不会标记为已取消" }, { status: 409 });
    }
    if (body.action === "clear") {
      const before = await readQueue();
      const promptIds = queuePromptIds(before, "queue_pending");
      if (promptIds.length === 0) return Response.json({ ok: true, confirmed: true, promptIds: [] });
      await comfyFetch("/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clear: true }),
      });
      const remainingPromptIds = await waitForQueueExit(promptIds);
      if (remainingPromptIds.length === 0) return Response.json({ ok: true, confirmed: true, promptIds });
      return Response.json({ ok: false, confirmed: false, remainingPromptIds, error: "后端已收到清空请求，但仍有等待任务未退出；状态确认前不会标记为已取消" }, { status: 409 });
    }
    if (body.action === "cancel-pending") {
      const promptId = typeof body.promptId === "string" ? body.promptId.trim() : "";
      if (!promptId) {
        return Response.json({ ok: false, error: "缺少要取消的任务编号" }, { status: 400 });
      }
      const before = await readQueue();
      if (!queuePromptIds(before, "queue_pending").includes(promptId)) {
        const running = queuePromptIds(before, "queue_running").includes(promptId);
        return Response.json({
          ok: false,
          error: running ? "该任务已经开始运行，请刷新后使用取消生成" : "该任务已不在等待队列，请刷新状态",
        }, { status: 409 });
      }
      await comfyFetch("/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delete: [promptId] }),
      });
      const remainingPromptIds = await waitForQueueExit([promptId]);
      if (remainingPromptIds.length === 0) return Response.json({ ok: true, confirmed: true, promptId });
      return Response.json({ ok: false, confirmed: false, error: "后端已收到取消排队请求，但任务尚未退出；状态确认前不会标记为已取消" }, { status: 409 });
    }
    if (body.action === "reorder-pending") {
      const promptIds = Array.isArray(body.promptIds)
        ? body.promptIds.flatMap((value: unknown) => typeof value === "string" && value.trim() ? [value.trim()] : [])
        : [];
      if (promptIds.length > 500 || promptIds.length !== new Set(promptIds).size) {
        return Response.json({ ok: false, error: "等待队列顺序无效，请刷新后重试" }, { status: 400 });
      }
      const before = await readQueue();
      const currentPromptIds = queuePromptIds(before, "queue_pending");
      if (promptIds.length !== currentPromptIds.length || promptIds.some((promptId) => !currentPromptIds.includes(promptId))) {
        return Response.json({ ok: false, error: "等待队列刚刚发生了变化，已停止排序，请刷新后重试" }, { status: 409 });
      }
      await comfyFetch("/prism/queue/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt_ids: promptIds }),
      });
      const after = await readQueue();
      const confirmedPromptIds = queuePromptIds(after, "queue_pending");
      if (!samePromptIds(confirmedPromptIds, promptIds)) {
        return Response.json({
          ok: false,
          confirmed: false,
          promptIds: confirmedPromptIds,
          error: "后端未确认新的等待顺序，界面将按实际队列刷新",
        }, { status: 409 });
      }
      return Response.json({ ok: true, confirmed: true, promptIds: confirmedPromptIds });
    }
    if (body.action === "free-memory") {
      await comfyFetch("/free", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
      });
      return Response.json({ ok: true });
    }
    if (body.action === "delete-history") {
      const promptId = typeof body.promptId === "string" ? body.promptId.trim() : "";
      if (!promptId) {
        return Response.json({ ok: false, error: "缺少要删除的历史记录编号" }, { status: 400 });
      }
      await comfyFetch("/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delete: [promptId] }),
      });
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "未知操作" }, { status: 400 });
  } catch (error) {
    return jsonError(error);
  }
}

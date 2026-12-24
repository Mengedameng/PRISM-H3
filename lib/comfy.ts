export const COMFY_URL = process.env.COMFY_URL || "http://127.0.0.1:8188";

export async function comfyFetch(path: string, init?: RequestInit) {
  const response = await fetch(`${COMFY_URL}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `ComfyUI 返回 ${response.status}`);
  }
  return response;
}

export function jsonError(error: unknown, status = 500) {
  const message = error instanceof Error ? error.message : "未知错误";
  return Response.json({ ok: false, error: message }, { status });
}

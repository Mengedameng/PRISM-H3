export async function callLlama({ endpoint, request, timeoutMs = 120_000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${endpoint.replace(/\/$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        temperature: 0.2,
        max_tokens: 1600,
        stream: false,
        ...request,
      }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error?.message || `Local model returned HTTP ${response.status}`);
    const raw = payload?.choices?.[0]?.message?.content;
    if (typeof raw !== "string") throw new Error("Local model returned no message content");
    let content;
    try {
      content = JSON.parse(raw);
    } catch {
      throw new Error("Local model response was not valid JSON");
    }
    return { content, usage: payload.usage ?? null };
  } finally {
    clearTimeout(timer);
  }
}

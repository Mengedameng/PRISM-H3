import { subscribeH3Progress } from "@/lib/h3-progress-broker";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let finished = false;
      controller.enqueue(encoder.encode(": listening\n\n"));
      const finish = () => {
        if (finished) return;
        finished = true;
        cleanup();
        try { controller.close(); } catch { /* Already closed by the browser. */ }
      };
      const unsubscribe = subscribeH3Progress(payload => {
        if (finished) return;
        try { controller.enqueue(encoder.encode(`data: ${payload.replace(/[\r\n]+/g, "")}\n\n`)); } catch { finish(); }
      });
      const heartbeat = setInterval(() => {
        try { controller.enqueue(encoder.encode(": keepalive\n\n")); } catch { finish(); }
      }, 15_000);
      cleanup = () => { unsubscribe(); clearInterval(heartbeat); request.signal.removeEventListener("abort", finish); };
      request.signal.addEventListener("abort", finish, { once: true });
      if (request.signal.aborted) finish();
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: {
    "Cache-Control": "no-cache, no-transform", "Content-Type": "text/event-stream; charset=utf-8",
    Connection: "keep-alive", "X-Accel-Buffering": "no",
  } });
}

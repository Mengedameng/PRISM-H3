import { timingSafeEqual } from "node:crypto";

function equalToken(left: string, right: string) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function authorizeIntegrationRequest(request: Request): Response | null {
  const expected = process.env.PRISM_H3_INTEGRATION_TOKEN || "";
  if (!expected) {
    return Response.json({ ok: false, error: "PRISM H3 集成桥接未启用" }, { status: 503 });
  }
  const authorization = request.headers.get("authorization") || "";
  const provided = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!provided || !equalToken(provided, expected)) {
    return Response.json({ ok: false, error: "PRISM H3 集成凭证无效" }, { status: 401 });
  }
  return null;
}

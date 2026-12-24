import { GET as getStatus } from "@/app/api/status/route";
import { authorizeIntegrationRequest } from "@/lib/integration-auth";

export async function GET(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  return denied ?? getStatus();
}

import { GET as getHistory } from "@/app/api/history/route";
import { authorizeIntegrationRequest } from "@/lib/integration-auth";

export async function GET(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  return denied ?? getHistory();
}

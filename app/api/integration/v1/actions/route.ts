import { POST as runAction } from "@/app/api/actions/route";
import { authorizeIntegrationRequest } from "@/lib/integration-auth";

export async function POST(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  return denied ?? runAction(request);
}

import { POST as upload } from "@/app/api/upload/route";
import { authorizeIntegrationRequest } from "@/lib/integration-auth";

export async function POST(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  return denied ?? upload(request);
}

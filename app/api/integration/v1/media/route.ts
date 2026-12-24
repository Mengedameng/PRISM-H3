import { GET as getMedia } from "@/app/api/media/route";
import { authorizeIntegrationRequest } from "@/lib/integration-auth";

export async function GET(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  return denied ?? getMedia(request);
}

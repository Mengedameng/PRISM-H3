import { POST as generate } from "@/app/api/generate/route";
import { authorizeIntegrationRequest } from "@/lib/integration-auth";

export async function POST(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  return denied ?? generate(request);
}

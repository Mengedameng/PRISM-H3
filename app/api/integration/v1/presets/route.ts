import { authorizeIntegrationRequest } from "@/lib/integration-auth";
import { ASPECT_RATIOS, RESOLUTIONS } from "@/lib/h3-workflow";

export async function GET(request: Request) {
  const denied = authorizeIntegrationRequest(request);
  if (denied) return denied;
  return Response.json({
    ok: true,
    apiVersion: 1,
    modes: ["text", "first", "first-last", "reference"],
    resolutions: Object.entries(RESOLUTIONS).map(([id, value]) => ({ id, label: value.label })),
    aspectRatios: Object.entries(ASPECT_RATIOS).map(([id, value]) => ({ id, label: value.label, hint: value.hint })),
    qualityPresets: [
      { id: "standard", label: "标准", steps: 20, accelerationModel: "none", spectrum: true },
      { id: "balanced", label: "均衡", steps: 10, accelerationModel: "none", spectrum: true },
      { id: "fast", label: "极速", steps: 6, accelerationModel: "turbo4", spectrum: false },
    ],
    limits: { seconds: { min: 1, max: 15 }, referenceImages: 9, referenceVideos: 3, referenceAudios: 3 },
  });
}

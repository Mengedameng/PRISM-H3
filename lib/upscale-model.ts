export function inferUpscaleModelScale(model: string) {
  const lower = model.toLowerCase();
  const match = lower.match(/x([248])(?=[^0-9]|$)/) || lower.match(/([248])x(?=[^0-9]|$)/);
  return match ? Number(match[1]) : 4;
}

function preferenceScore(model: string, requestedScale: number) {
  const lower = model.toLowerCase();
  const nativeScale = inferUpscaleModelScale(model);
  const preferredScale = requestedScale <= 2 ? 2 : 4;
  let score = nativeScale === preferredScale ? 0 : 100;

  if (preferredScale === 2) {
    if (lower.includes("real_esrgan_x2plus")) score -= 30;
    else if (lower.includes("realesrgan_x2")) score -= 20;
    else if (lower.includes("nomos")) score -= 10;
  } else {
    if (lower.includes("ultrasharp")) score -= 30;
    else if (lower.includes("esrgan")) score -= 20;
  }
  return score;
}

export function chooseUpscaleModelForScale(models: string[], requestedScale: number) {
  return [...models].sort((left, right) =>
    preferenceScore(left, requestedScale) - preferenceScore(right, requestedScale),
  )[0] || "";
}

export function upscaleModelLabel(model: string) {
  if (!model) return "AI 模型";
  const lower = model.toLowerCase();
  const scale = inferUpscaleModelScale(model);
  if (lower.includes("ultrasharp")) return `UltraSharp ${scale}×`;
  if (lower.includes("real_esrgan") || lower.includes("realesrgan")) return `RealESRGAN ${scale}×`;
  if (lower.includes("nomos")) return `Nomos ${scale}×`;
  return `${model} · 原生 ${scale}×`;
}

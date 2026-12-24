type GenerationRiskInput = {
  width: number;
  height: number;
  seconds: number;
  steps: number;
  lowVram: boolean;
};

export function generationNeedsRiskConfirmation({
  width,
  height,
  seconds,
  steps,
  lowVram,
}: GenerationRiskInput) {
  const pixels = width * height;
  return lowVram
    ? pixels >= 900_000 || (pixels >= 700_000 && seconds >= 8 && steps >= 20)
    : pixels >= 1_800_000 || (pixels >= 900_000 && seconds >= 8 && steps >= 20);
}

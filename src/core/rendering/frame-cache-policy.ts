/** Default combined budget for finished preview frames; zero disables the cache. */
export const DEFAULT_FRAME_CACHE_BUDGET_MB = 2_048;
export const MAX_FRAME_CACHE_BUDGET_MB = 65_536;

export function isFrameCacheBudget(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_FRAME_CACHE_BUDGET_MB
  );
}

export function normalizeFrameCacheBudget(value: unknown): number {
  return isFrameCacheBudget(value) ? value : DEFAULT_FRAME_CACHE_BUDGET_MB;
}

/** Index of the composition frame that contains `time`, tolerant of float drift at boundaries. */
export function compositionFrameIndex(
  time: number,
  frameRate: { numerator: number; denominator: number },
): number {
  return Math.floor((time * frameRate.numerator) / frameRate.denominator + 1e-6);
}

export function compositionFrameTime(
  frame: number,
  frameRate: { numerator: number; denominator: number },
): number {
  return (frame * frameRate.denominator) / frameRate.numerator;
}

/** Reserve a bounded slice of the renderer budget. Small frames benefit little from GPU replay. */
export function previewTextureBudgetMb(
  width: number,
  height: number,
  memoryMb: number,
  cacheBytes: number,
): number {
  if (width * height < 1024 * 1024) return 0;
  const limit = Math.floor(Math.min(memoryMb / 4, memoryMb - 384, 512, cacheBytes / 1048576));
  const bytes = width * height * 4;
  const slots = Math.floor((limit * 1048576) / bytes);
  return slots > 0 ? Math.ceil((slots * bytes) / 1048576) : 0;
}

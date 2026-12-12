import type { Composition, Layer, MotionBlurSettings } from "../types";

export type { MotionBlurSettings } from "../types";

export const DEFAULT_MOTION_BLUR_SETTINGS: MotionBlurSettings = Object.freeze({
  enabled: false,
  shutterAngle: 180,
  shutterPhase: -90,
  samplesPerFrame: 8,
  adaptiveSampleLimit: 32,
});

export function compositionMotionBlurSettings(
  composition: Pick<Composition, "motionBlur">,
): MotionBlurSettings {
  return normalizeMotionBlurSettings(composition.motionBlur ?? DEFAULT_MOTION_BLUR_SETTINGS);
}

export function layerSupportsMotionBlur(layer: Pick<Layer, "kind">): boolean {
  return !["audio", "null", "camera", "light", "adjustment", "generator"].includes(layer.kind);
}

export function normalizeMotionBlurSettings(
  value: Partial<MotionBlurSettings>,
): MotionBlurSettings {
  const samplesPerFrame = boundedInteger(
    value.samplesPerFrame,
    2,
    64,
    DEFAULT_MOTION_BLUR_SETTINGS.samplesPerFrame,
  );
  return {
    enabled: value.enabled === true,
    shutterAngle: bounded(value.shutterAngle, 0, 720, DEFAULT_MOTION_BLUR_SETTINGS.shutterAngle),
    shutterPhase: bounded(value.shutterPhase, -720, 720, DEFAULT_MOTION_BLUR_SETTINGS.shutterPhase),
    samplesPerFrame,
    adaptiveSampleLimit: Math.max(
      samplesPerFrame,
      boundedInteger(
        value.adaptiveSampleLimit,
        2,
        128,
        DEFAULT_MOTION_BLUR_SETTINGS.adaptiveSampleLimit,
      ),
    ),
  };
}

/** Shutter timing: phase locates opening and angle defines exposure length in frame units. */
export function motionBlurInterval(
  frameTime: number,
  frameRate: number,
  settings: MotionBlurSettings,
) {
  const safeTime = Number.isFinite(frameTime) ? frameTime : 0;
  const safeFrameRate = bounded(frameRate, 1, 1_000, 60);
  const frameDuration = 1 / safeFrameRate;
  const duration = (bounded(settings.shutterAngle, 0, 720, 180) / 360) * frameDuration;
  const openTime =
    safeTime + (bounded(settings.shutterPhase, -720, 720, -90) / 360) * frameDuration;
  return { openTime, duration };
}

function bounded(
  value: number | undefined,
  minimum: number,
  maximum: number,
  fallback: number,
): number {
  const finite = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(maximum, Math.max(minimum, finite));
}

function boundedInteger(
  value: number | undefined,
  minimum: number,
  maximum: number,
  fallback: number,
): number {
  return Math.round(bounded(value, minimum, maximum, fallback));
}

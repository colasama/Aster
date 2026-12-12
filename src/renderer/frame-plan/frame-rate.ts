import { gcd, integer, object, requirePlan } from "./canonical";
import { validateFrameTime } from "./time";
import type { FrameRate } from "./types";

export function validateFrameRate(value: unknown): FrameRate {
  const rate = object(value, ["kind", "numerator", "denominator"]);
  if (rate.kind === "rational") {
    const numerator = integer(rate.numerator, 1, 0xffff_ffff);
    const denominator = integer(rate.denominator, 1, 0xffff_ffff);
    requirePlan(
      gcd(BigInt(numerator), BigInt(denominator)) === 1n,
      "invalid_rational",
      "Frame rate must be reduced",
    );
    return { kind: "rational", numerator, denominator };
  }
  requirePlan(rate.kind === "binary_ratio", "unknown_variant", "Unknown frame rate variant");
  const numerator = validateFrameTime(rate.numerator);
  const denominator = validateFrameTime(rate.denominator);
  requirePlan(
    numerator.kind === "binary_rational" &&
      denominator.kind === "binary_rational" &&
      !numerator.negative &&
      !denominator.negative &&
      numerator.significand > 0 &&
      denominator.significand > 0,
    "invalid_rational",
    "Binary frame rate scalars must be positive finite binary64 values",
  );
  return { kind: "binary_ratio", numerator, denominator };
}

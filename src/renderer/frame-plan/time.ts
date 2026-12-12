import { gcd, integer, object, requirePlan } from "./canonical";
import type { FrameTime } from "./types";

export function validateFrameTime(value: unknown): FrameTime {
  requirePlan(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "invalid_rational",
    "Frame time must be a tagged object",
  );
  const kind = (value as Record<string, unknown>).kind;
  if (kind === "rational") {
    const time = object(value, ["kind", "value", "scale"]);
    const numerator = integer(time.value, -Number.MAX_SAFE_INTEGER);
    const scale = integer(time.scale, 1, 0xffff_ffff);
    requirePlan(
      gcd(BigInt(numerator), BigInt(scale)) === 1n,
      "invalid_rational",
      "Time must be a reduced rational",
    );
    return { kind, value: numerator, scale };
  }
  requirePlan(kind === "binary_rational", "unknown_variant", "Unknown frame time variant");
  const time = object(value, ["kind", "negative", "significand", "exponent"]);
  requirePlan(typeof time.negative === "boolean", "invalid_rational", "Invalid binary time sign");
  const significand = integer(time.significand);
  const exponent = integer(time.exponent, -1074, 1023);
  const high = Math.floor(significand / 0x1_0000_0000);
  const low = significand >>> 0;
  const highestBit = high === 0 ? 31 - Math.clz32(low) : 63 - Math.clz32(high);
  requirePlan(
    significand === 0 ? exponent === 0 : (low & 1) === 1 && highestBit + exponent <= 1023,
    "invalid_rational",
    "Binary time must be a canonical finite binary64 value",
  );
  return { kind, negative: time.negative, significand, exponent };
}

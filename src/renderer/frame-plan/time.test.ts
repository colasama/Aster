import { describe, expect, it } from "vitest";
import { frameTimeFromNumber, frameTimeToNumber, validateFrameTime } from "./time";
import type { BinaryRationalTime, FrameTime } from "./types";

function bits(value: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0);
}

function fromBits(value: bigint): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, value);
  return view.getFloat64(0);
}

function canonicalHeaderFromBits(raw: bigint): BinaryRationalTime {
  const encodedExponent = Number((raw >> 52n) & 0x7ffn);
  const mantissa = (raw & 0x000f_ffff_ffff_ffffn) | (encodedExponent === 0 ? 0n : 1n << 52n);
  const negative = (raw & (1n << 63n)) !== 0n;
  if (mantissa === 0n) return { kind: "binary_rational", negative, significand: 0, exponent: 0 };

  // The oracle normalizes the raw integer's digit string, independently of word arithmetic.
  const digits = mantissa.toString(2);
  const significantDigits = digits.replace(/0+$/, "");
  return {
    kind: "binary_rational",
    negative,
    significand: Number(BigInt(`0b${significantDigits}`)),
    exponent:
      (encodedExponent === 0 ? -1074 : encodedExponent - 1075) +
      digits.length -
      significantDigits.length,
  };
}

describe("exact frame request time", () => {
  it("round-trips both signs and exponent-stratified binary64 significands without rounding", () => {
    let seed = 0x1234_5678_9abc_def0n;
    for (const exponent of [0n, 1n, 2n, 1022n, 1023n, 1024n, 2045n, 2046n]) {
      seed = (seed * 6364136223846793005n + 1442695040888963407n) & 0xffff_ffff_ffff_ffffn;
      for (const fraction of [0n, 1n, 0x000f_ffff_ffff_ffffn, seed & 0x000f_ffff_ffff_ffffn]) {
        for (const sign of [0n, 1n << 63n]) {
          const original = sign | (exponent << 52n) | fraction;
          const time = frameTimeFromNumber(fromBits(original));
          expect(time).toEqual(canonicalHeaderFromBits(original));
          expect(bits(frameTimeToNumber(time))).toBe(original);
        }
      }
    }
  });

  it("accepts only canonical tagged finite time values", () => {
    const valid = { kind: "binary_rational", negative: false, significand: 1, exponent: 0 };
    for (const time of [
      null,
      {},
      { value: 1, scale: 1 },
      { ...valid, unknown: 1 },
      { ...valid, kind: "binary" },
      { ...valid, negative: 0 },
      { ...valid, significand: 2 },
      { ...valid, significand: -1 },
      { ...valid, significand: 1.5 },
      { ...valid, significand: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, significand: -0 },
      { ...valid, significand: 0, exponent: 1 },
      { ...valid, exponent: -0 },
      { ...valid, exponent: -1075 },
      { ...valid, exponent: 1024 },
      { ...valid, significand: 3, exponent: 1023 },
      { kind: "rational", value: -0, scale: 1 },
      { kind: "rational", value: 2, scale: 2 },
      { kind: "rational", value: 1, scale: 0 },
      { kind: "rational", value: 1, scale: 0x1_0000_0000 },
    ]) {
      expect(() => validateFrameTime(time)).toThrow();
      expect(() => frameTimeToNumber(time as FrameTime)).toThrow();
    }
    for (const value of [NaN, Infinity, -Infinity])
      expect(() => frameTimeFromNumber(value)).toThrow(/finite/);
    expect(frameTimeToNumber({ kind: "rational", value: -1001, scale: 1000 })).toBe(-1.001);
  });
});

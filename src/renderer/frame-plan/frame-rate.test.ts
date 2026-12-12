import { describe, expect, it } from "vitest";
import { frameRateFromNumbers, validateFrameRate } from "./frame-rate";
import { frameTimeFromNumber } from "./time";

describe("exact frame rate metadata", () => {
  it("normalizes the full positive u32 domain without signed truncation or loss of ratio", () => {
    for (const [numerator, denominator, expectedNumerator, expectedDenominator] of [
      [30, 1, 30, 1],
      [48000, 2002, 24000, 1001],
      [0xffff_ffff, 0xffff_ffff, 1, 1],
      [0xffff_ffff, 3, 1431655765, 1],
      [0xffff_fffe, 0x8000_0000, 2147483647, 1073741824],
      [0xffff_ffff, 0xffff_fffe, 4294967295, 4294967294],
      [1, 0xffff_ffff, 1, 4294967295],
      [2971215073, 1836311903, 2971215073, 1836311903],
    ]) {
      const input = Object.freeze({ numerator, denominator });
      const rate = frameRateFromNumbers(input);
      expect(rate).toEqual({
        kind: "rational",
        numerator: expectedNumerator,
        denominator: expectedDenominator,
      });
      expect(validateFrameRate(rate)).toEqual(rate);
      if (rate.kind !== "rational") throw new Error("Expected a bounded rational");
      expect(BigInt(rate.numerator) * BigInt(denominator)).toBe(
        BigInt(rate.denominator) * BigInt(numerator),
      );
    }
  });

  it("reduces only exact ratios that fit the bounded rational branch", () => {
    for (const input of [
      { numerator: 48000, denominator: 2002 },
      { numerator: 24000, denominator: 1001 },
    ])
      expect(frameRateFromNumbers(input)).toEqual({
        kind: "rational",
        numerator: 24000,
        denominator: 1001,
      });
    expect(frameRateFromNumbers({ numerator: 7.5, denominator: 0.25 })).toEqual({
      kind: "rational",
      numerator: 30,
      denominator: 1,
    });
    expect(
      frameRateFromNumbers({ numerator: Number.MAX_VALUE, denominator: Number.MAX_VALUE }),
    ).toEqual({
      kind: "rational",
      numerator: 1,
      denominator: 1,
    });
  });

  it("rejects nonpositive/nonfinite sources, untagged rates and invalid binary components", () => {
    for (const bad of [0, -0, -1, NaN, Infinity]) {
      expect(() => frameRateFromNumbers({ numerator: bad, denominator: 1 })).toThrow();
      expect(() => frameRateFromNumbers({ numerator: 1, denominator: bad })).toThrow();
    }
    for (const rate of [
      { numerator: 30, denominator: 1 },
      { kind: "rational", numerator: 60, denominator: 2 },
      { kind: "rational", numerator: 0x1_0000_0000, denominator: 1 },
      {
        kind: "binary_ratio",
        numerator: frameTimeFromNumber(-1),
        denominator: frameTimeFromNumber(1),
      },
      {
        kind: "binary_ratio",
        numerator: frameTimeFromNumber(0),
        denominator: frameTimeFromNumber(1),
      },
      {
        kind: "binary_ratio",
        numerator: frameTimeFromNumber(1),
        denominator: { kind: "rational", value: 1, scale: 1 },
      },
    ])
      expect(() => validateFrameRate(rate)).toThrow();
  });
});

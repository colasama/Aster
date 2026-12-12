import { describe, expect, it } from "vitest";
import { validateFrameRate } from "./frame-rate";

describe("exact frame rate metadata", () => {
  it("rejects untagged rates and invalid rational or binary components", () => {
    const one = { kind: "binary_rational", negative: false, significand: 1, exponent: 0 };
    for (const rate of [
      { numerator: 30, denominator: 1 },
      { kind: "rational", numerator: 60, denominator: 2 },
      { kind: "rational", numerator: 0x1_0000_0000, denominator: 1 },
      {
        kind: "binary_ratio",
        numerator: { ...one, negative: true },
        denominator: one,
      },
      {
        kind: "binary_ratio",
        numerator: { ...one, significand: 0 },
        denominator: one,
      },
      {
        kind: "binary_ratio",
        numerator: one,
        denominator: { kind: "rational", value: 1, scale: 1 },
      },
    ])
      expect(() => validateFrameRate(rate)).toThrow();
  });
});

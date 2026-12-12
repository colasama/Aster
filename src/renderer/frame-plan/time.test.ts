import { describe, expect, it } from "vitest";
import { validateFrameTime } from "./time";

describe("exact frame request time", () => {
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
    }
    for (const time of [
      { ...valid, exponent: -1074 },
      { ...valid, significand: Number.MAX_SAFE_INTEGER, exponent: 971 },
      { kind: "rational", value: -1001, scale: 1000 },
    ])
      expect(validateFrameTime(time)).toEqual(time);
  });
});

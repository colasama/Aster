import { describe, expect, it } from "vitest";
import type { Animatable } from "../types";
import { sampleGraph } from "./graph-sampling";
import { evaluateAnimatable, timeAtFrame } from "./timeline";

describe("time-addressable graph sampling", () => {
  it("preserves temporal Bezier overshoot instead of bounding samples to keyframe values", () => {
    const property: Animatable = {
      mode: "animated",
      keyframes: [
        {
          id: "a",
          time: 0,
          value: 0,
          interpolation: "bezier",
          easing: [0.25, 1.8, 0.75, 1.8],
        },
        { id: "b", time: 1, value: 100, interpolation: "linear" },
      ],
    };
    const samples = sampleGraph({
      evaluate: (time) => evaluateAnimatable(property, time),
      startTime: 0,
      endTime: 1,
      pixelWidth: 512,
      maxSamples: 1_024,
    });

    expect(Math.max(...samples.values.subarray(0, samples.count))).toBeGreaterThan(100);
    expect([...samples.speeds.subarray(0, samples.count)].every(Number.isFinite)).toBe(true);
  });

  it("subdivides curved segments to a bounded screen-space error at low zoom", () => {
    const property: Animatable = {
      mode: "animated",
      keyframes: [
        {
          id: "a",
          time: 0,
          value: 0,
          interpolation: "bezier",
          easing: [0.08, 2.8, 0.22, 1.4],
        },
        { id: "b", time: 1, value: 100, interpolation: "linear" },
      ],
    };
    const samples = sampleGraph({
      evaluate: (time) => evaluateAnimatable(property, time),
      startTime: 0,
      endTime: 1,
      pixelWidth: 4,
      pixelHeight: 400,
      maxSamples: 256,
      breakpoints: property.keyframes.map((keyframe) => keyframe.time),
    });
    const reference = Array.from({ length: 20_001 }, (_, index) =>
      evaluateAnimatable(property, index / 20_000),
    );

    expect(samples.count).toBeGreaterThan(5);
    expect(samples.count).toBeLessThanOrEqual(256);
    expect(samples.timeStep).toBe(0);
    expect(Math.max(...samples.values.subarray(0, samples.count))).toBeCloseTo(
      Math.max(...reference),
      1,
    );
  });

  it("handles zero display duration and coincident keyframes deterministically", () => {
    const property: Animatable = {
      mode: "animated",
      keyframes: [
        { id: "a", time: 1, value: 10, interpolation: "linear" },
        { id: "b", time: 1, value: 30, interpolation: "linear" },
      ],
    };
    const samples = sampleGraph({
      evaluate: (time) => evaluateAnimatable(property, time),
      startTime: 1,
      endTime: 1,
      pixelWidth: 800,
    });

    expect(samples.count).toBe(1);
    expect(samples.timeStep).toBe(0);
    expect(samples.values[0]).toBe(30);
    expect(samples.speeds[0]).toBe(0);
  });

  it("keeps fractional-frame-rate sampling and value-per-second speed precise", () => {
    const frameRate = { numerator: 30_000, denominator: 1_001 };
    const endTime = timeAtFrame(240, frameRate);
    const rate = frameRate.numerator / frameRate.denominator;
    const samples = sampleGraph({
      evaluate: (time) => -12 + time * rate,
      startTime: timeAtFrame(120, frameRate),
      endTime,
      pixelWidth: 320,
    });

    expect(samples.times[0]).toBeCloseTo(timeAtFrame(120, frameRate), 12);
    expect(samples.times[samples.count - 1]).toBeCloseTo(endTime, 12);
    for (let index = 0; index < samples.count; index += 1)
      expect(samples.speeds[index]).toBeCloseTo(rate, 8);
  });
});

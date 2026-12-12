import { describe, expect, it } from "vitest";
import { moveLayerTimingGroup, normalizeWorkArea, trimLayerTimingGroup } from "./timeline-editing";

const frame = 1 / 30;

describe("Timeline editing primitives", () => {
  it("moves multiple layers as one bounded transaction and ignores self snap targets", () => {
    const moved = moveLayerTimingGroup(
      [
        { id: "a", inPoint: 1, outPoint: 3 },
        { id: "b", inPoint: 2, outPoint: 5 },
      ],
      "a",
      9,
      10,
      frame,
      100,
      [{ id: "a", time: 1.02, kind: "layer-in" }],
    );
    expect(moved).toEqual([
      { id: "a", inPoint: 6, outPoint: 8 },
      { id: "b", inPoint: 7, outPoint: 10 },
    ]);
  });

  it("keeps a sub-frame layer stable when trimming its in point forward", () => {
    const layer = { id: "short", inPoint: 0, outPoint: 1 / 240 };
    expect(trimLayerTimingGroup([layer], "in", layer.id, 1, 10, frame, 100)).toEqual([layer]);
  });

  it("keeps a sub-frame layer stable when trimming its out point backward", () => {
    const layer = { id: "short", inPoint: 1, outPoint: 1 + 1 / 240 };
    expect(trimLayerTimingGroup([layer], "out", layer.id, 0, 10, frame, 100)).toEqual([layer]);
  });

  it("uses sub-frame members as valid group trim boundaries", () => {
    const layers = [
      { id: "active", inPoint: 1, outPoint: 2 },
      { id: "short", inPoint: 2, outPoint: 2 + 1 / 240 },
    ];
    expect(trimLayerTimingGroup(layers, "in", "active", 5, 10, frame, 100)).toEqual(layers);
    expect(trimLayerTimingGroup(layers, "out", "active", 0, 10, frame, 100)).toEqual(layers);
  });

  it("normalizes work areas to frames and guarantees a non-empty range", () => {
    expect(normalizeWorkArea(1.01, 2.02, 10, frame)).toEqual({ start: 1, end: 2.033333333333333 });
    expect(normalizeWorkArea(10, 10, 10, frame)).toEqual({
      start: 9.966666666666667,
      end: 10,
    });
  });
});

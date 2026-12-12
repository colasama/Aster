import { describe, expect, it, vi } from "vitest";
import {
  localToComposition,
  moveAnchorPreservingGeometry,
  resizeViewportTransform,
  ViewportPreviewCoalescer,
  type ViewportTransform2d,
} from "./transform-interaction";

const transform: ViewportTransform2d = {
  position: [400, 300],
  scale: [150, 75],
  rotation: 30,
  anchor: [100, 50],
  size: [200, 100],
};

describe("viewport transform interaction", () => {
  it("moves an anchor without changing rendered geometry", () => {
    const before = localToComposition([20, 30], transform);
    const moved = moveAnchorPreservingGeometry(transform, [150, 20]);
    expect(localToComposition([20, 30], moved)).toEqual(
      expect.arrayContaining([expect.closeTo(before[0], 8), expect.closeTo(before[1], 8)]),
    );
  });

  it("resizes in rotated local axes while preserving the opposite edge", () => {
    const simple: ViewportTransform2d = {
      position: [300, 200],
      scale: [100, 100],
      rotation: 30,
      anchor: [50, 50],
      size: [100, 100],
    };
    const fixed = localToComposition([0, 50], simple);
    const pointer = localToComposition([200, 50], { ...simple, scale: [100, 100] });
    const resized = resizeViewportTransform(simple, "east", pointer);
    expect(resized.scale).toEqual(expect.arrayContaining([expect.closeTo(200, 8), 100]));
    expect(localToComposition([0, 50], resized)).toEqual(
      expect.arrayContaining([expect.closeTo(fixed[0], 8), expect.closeTo(fixed[1], 8)]),
    );
  });

  it("keeps the Window receiver for browser animation-frame methods", () => {
    let scheduled: FrameRequestCallback | undefined;
    const requestFrame = vi.fn(function (this: typeof globalThis, callback) {
      expect(this).toBe(globalThis);
      scheduled = callback;
      return 17;
    });
    const cancelFrame = vi.fn(function (this: typeof globalThis, handle) {
      expect(this).toBe(globalThis);
      expect(handle).toBe(17);
    });
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    try {
      const publish = vi.fn();
      const coalescer = new ViewportPreviewCoalescer(publish);
      coalescer.update(1);
      scheduled?.(0);
      expect(publish).toHaveBeenCalledWith(1);
      coalescer.update(2);
      coalescer.cancel();
      expect(requestFrame).toHaveBeenCalledTimes(2);
      expect(cancelFrame).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

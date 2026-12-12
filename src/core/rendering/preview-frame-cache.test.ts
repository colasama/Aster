import { describe, expect, it, vi } from "vitest";
import {
  compositionFrameIndex,
  compositionFrameTime,
  isFrameCacheBudget,
  normalizeFrameCacheBudget,
} from "./frame-cache-policy";
import { type CachedPreviewFrame, PreviewFrameCache } from "./preview-frame-cache";

const MIB = 1024 * 1024;

function frame(megabytes = 1): CachedPreviewFrame {
  return { pixels: new ArrayBuffer(megabytes * MIB), width: 512, height: 512, pixelFormat: "bgra" };
}

function immediateCache(budgetMb: number) {
  const notify = vi.fn();
  const cache = new PreviewFrameCache(budgetMb, (deliver) => deliver());
  cache.subscribe(notify);
  return { cache, notify };
}

describe("preview frame cache", () => {
  it("drops a composition's frames when its scope changes and rejects stale captures", () => {
    const { cache } = immediateCache(8);
    cache.activate("comp", "v1");
    cache.activate("other", "o1");
    cache.store("comp", "v1", 0, frame());
    cache.store("other", "o1", 5, frame());
    expect(cache.lookup("comp", "v2", 0)).toBeUndefined();
    expect(cache.cachedFrames("comp")).toEqual([]);
    expect(cache.cachedFrames("other")).toEqual([5]);
    // A readback that finishes after the edit must not resurrect the old version.
    expect(cache.store("comp", "v1", 1, frame())).toBe(false);
    expect(cache.store("comp", "v2", 1, frame())).toBe(true);
  });

  it("quantizes rational frame rates without boundary drift", () => {
    const ntsc = { numerator: 30_000, denominator: 1_001 };
    expect(compositionFrameIndex(compositionFrameTime(299, ntsc), ntsc)).toBe(299);
    expect(compositionFrameIndex(0.0333, { numerator: 30, denominator: 1 })).toBe(0);
    expect(normalizeFrameCacheBudget(-1)).toBe(2_048);
    expect(isFrameCacheBudget(0)).toBe(true);
    expect(isFrameCacheBudget(1.5)).toBe(false);
  });
});

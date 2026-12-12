import { describe, expect, it } from "vitest";
import { detectImageSequence } from "./image-sequence";
import { ImageSequenceFrameCache, resolveImageSequenceFrame } from "./image-sequence-runtime";

const file = (name: string, size = 10) => ({ name, size, lastModified: 1, type: "image/png" });

describe("image sequence runtime", () => {
  it("resolves exact and missing frames with deterministic policies", () => {
    const sequence = detectImageSequence([
      file("shot_1001.png"),
      file("shot_1003.png"),
      file("shot_1006.png"),
    ]);
    const rate = { numerator: 24, denominator: 1 };
    expect(resolveImageSequenceFrame(sequence, 0, rate)).toMatchObject({
      requestedFrame: 1001,
      actualFrame: 1001,
      missing: false,
    });
    expect(resolveImageSequenceFrame(sequence, 1 / 24, rate)).toMatchObject({
      requestedFrame: 1002,
      actualFrame: 1001,
      missing: true,
    });
    expect(
      resolveImageSequenceFrame(sequence, 4 / 24, rate, { missingFramePolicy: "nearest" }),
    ).toMatchObject({ requestedFrame: 1005, actualFrame: 1006 });
    expect(() =>
      resolveImageSequenceFrame(sequence, 1 / 24, rate, { missingFramePolicy: "error" }),
    ).toThrow("1002 is missing");
    expect(resolveImageSequenceFrame(sequence, 6 / 24, rate, { loop: true })).toMatchObject({
      requestedFrame: 1001,
      actualFrame: 1001,
    });
  });

  it("does not resurrect an in-flight decode after invalidate or clear", async () => {
    const releases: Array<(value: string) => void> = [];
    const cache = new ImageSequenceFrameCache({
      decode: (source: ReturnType<typeof file>) =>
        new Promise<string>((resolve) => releases.push(() => resolve(source.name))),
      estimateBytes: () => 4,
    });
    const frame = { frame: 1, file: file("a0001.png") };
    const invalidated = cache.get(frame);
    cache.invalidate(frame);
    releases.shift()?.("a0001.png");
    await invalidated;
    expect(cache.size).toBe(0);
    const cleared = cache.get(frame);
    cache.clear();
    releases.shift()?.("a0001.png");
    await cleared;
    expect(cache.size).toBe(0);
  });
});

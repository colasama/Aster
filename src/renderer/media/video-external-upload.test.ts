import { describe, expect, it } from "vitest";
import { compareVideoProbeSamples } from "./video-external-upload";

function paddedRows(tight: Uint8Array, width: number, height: number): Uint8Array {
  const padded = new Uint8Array(256 * height);
  for (let y = 0; y < height; y += 1)
    padded.set(tight.subarray(y * width * 4, (y + 1) * width * 4), y * 256);
  return padded;
}

describe("video external upload validation", () => {
  it("accepts close GPU readback values while ignoring row padding and alpha", () => {
    const reference = Uint8Array.from({ length: 48 }, (_, index) =>
      index % 4 === 3 ? 255 : 80 + index,
    );
    const gpu = Uint8Array.from(reference, (value, index) =>
      index % 4 === 3 ? 0 : Math.min(255, value + 3),
    );
    const result = compareVideoProbeSamples(reference, paddedRows(gpu, 2, 6), 2, 6);
    expect(result.matches).toBe(true);
    expect(result.reason).toBe("gpu-readback-matched-reference");
    expect(result.meanError).toBe(3);
  });

  it("rejects a silent-zero GPU readback", () => {
    const reference = new Uint8Array(48).fill(160);
    const result = compareVideoProbeSamples(reference, new Uint8Array(256 * 6), 2, 6);
    expect(result).toMatchObject({ matches: false, reason: "gpu-readback-mismatch" });
  });

  it("does not validate a near-black reference against a silent-zero GPU frame", () => {
    const reference = new Uint8Array(48).fill(5);
    const result = compareVideoProbeSamples(reference, new Uint8Array(256 * 6), 2, 6);
    expect(result).toEqual({ matches: false, reason: "reference-frame-inconclusive" });
  });
});

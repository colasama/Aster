import { describe, expect, it } from "vitest";
import { detectImageSequence } from "./image-sequence";
import { resolveImageSequenceFrame } from "./image-sequence-runtime";

const file = (name: string) => ({ name, size: 10, lastModified: 1, type: "image/png" });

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
});

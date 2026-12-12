import { describe, expect, it } from "vitest";
import { createBlankProject } from "../core/project/project";
import {
  appendRenderSequenceName,
  createRenderQueueJobAsync,
  isValidSequencePattern,
} from "./render-job-builder";

describe("render job builder", () => {
  it("captures an immutable rational-frame work area", async () => {
    const project = createBlankProject();
    const composition = project.compositions[0];
    composition.frameRate = { numerator: 30_000, denominator: 1_001 };
    composition.duration = 10;
    composition.workArea = { start: 1.001, end: 4.004 };
    const job = await createRenderQueueJobAsync({
      composition,
      project,
      projectRevision: 9,
      antiAliasing: "fxaa",
      output: { kind: "pngSequence", fileNamePattern: "frame_[######].png" },
      destination: "C:\\renders\\Main-frames",
      range: "workArea",
      currentTime: 0,
    });
    expect(job).toMatchObject({
      antiAliasing: "fxaa",
      startFrame: 30,
      endFrameExclusive: 120,
      frameRate: { numerator: 30_000, denominator: 1_001 },
      outputs: [{ kind: "pngSequence", fileNamePattern: "frame_[######].png" }],
    });
    expect(JSON.parse(job.projectSnapshot)).toMatchObject({ id: project.id, schemaVersion: 10 });
  });

  it("builds a filesystem-safe sequence destination on either path style", () => {
    expect(appendRenderSequenceName("C:\\renders\\", 'Main: "Cut"')).toBe(
      "C:\\renders\\Main- -Cut--frames",
    );
    expect(appendRenderSequenceName("/renders", "Main/Cut")).toBe("/renders/Main-Cut-frames");
  });

  it("validates sequence patterns the same way the publisher does", () => {
    expect(isValidSequencePattern("frame_[######].png")).toBe(true);
    expect(isValidSequencePattern("plain.png")).toBe(true);
    expect(isValidSequencePattern("nested/frame.png")).toBe(false);
    expect(isValidSequencePattern("..\\frame.png")).toBe(false);
    expect(isValidSequencePattern("frame.exr")).toBe(false);
    expect(isValidSequencePattern("frame_[##]_[##].png")).toBe(false);
    expect(isValidSequencePattern("   ")).toBe(false);
  });
});

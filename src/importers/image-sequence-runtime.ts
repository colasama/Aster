import {
  type ImageSequenceFrame,
  type ImageSequenceSelection,
  type SequenceFileLike,
  sequenceFrameAtTime,
} from "./image-sequence";

export type MissingSequenceFramePolicy = "error" | "holdPrevious" | "nearest";

export interface ResolvedSequenceFrame<FileType extends SequenceFileLike = SequenceFileLike> {
  requestedFrame: number;
  actualFrame: number;
  missing: boolean;
  file: FileType;
}

/** Resolves an exact or policy-selected sequence frame with logarithmic lookup. */
export function resolveImageSequenceFrame<FileType extends SequenceFileLike>(
  sequence: ImageSequenceSelection<FileType>,
  time: number,
  frameRate: { numerator: number; denominator: number },
  options: { loop?: boolean; missingFramePolicy?: MissingSequenceFramePolicy } = {},
): ResolvedSequenceFrame<FileType> {
  if (sequence.frames.length === 0) throw new Error("Image sequence has no available frames");
  const requestedFrame = sequenceFrameAtTime(sequence, time, frameRate, options.loop);
  const insertion = lowerBound(sequence.frames, requestedFrame);
  const exact = sequence.frames[insertion];
  if (exact?.frame === requestedFrame)
    return { requestedFrame, actualFrame: requestedFrame, missing: false, file: exact.file };
  const policy = options.missingFramePolicy ?? "holdPrevious";
  if (policy === "error") throw new Error(`Image sequence frame ${requestedFrame} is missing`);
  const before = sequence.frames[Math.max(0, insertion - 1)];
  const after = sequence.frames[Math.min(sequence.frames.length - 1, insertion)];
  const selected =
    policy === "holdPrevious" ? (before ?? after) : nearestFrame(requestedFrame, before, after);
  if (!selected) throw new Error("Image sequence has no resolvable frame");
  return {
    requestedFrame,
    actualFrame: selected.frame,
    missing: true,
    file: selected.file,
  };
}

function lowerBound<FileType extends SequenceFileLike>(
  frames: readonly ImageSequenceFrame<FileType>[],
  frame: number,
): number {
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((frames[middle]?.frame ?? Number.POSITIVE_INFINITY) < frame) low = middle + 1;
    else high = middle;
  }
  return low;
}

function nearestFrame<FileType extends SequenceFileLike>(
  requested: number,
  before: ImageSequenceFrame<FileType> | undefined,
  after: ImageSequenceFrame<FileType> | undefined,
): ImageSequenceFrame<FileType> | undefined {
  if (!before) return after;
  if (!after) return before;
  return requested - before.frame <= after.frame - requested ? before : after;
}

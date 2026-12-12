import type { BezierPath } from "../../core/types";

export function createDefaultBezierPath(): BezierPath {
  return {
    closed: false,
    vertices: [
      { position: [-0.5, 0.25], inTangent: [0, 0], outTangent: [0.28, -0.5] },
      { position: [0.5, -0.25], inTangent: [-0.28, 0.5], outTangent: [0, 0] },
    ],
  };
}

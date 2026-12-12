import {
  compositionFrameIndex,
  compositionFrameTime,
} from "../../core/rendering/frame-cache-policy";
import type { BeautyFrameRequest } from "../presentation/beauty-frame";
import { previewFrameScope } from "./preview-frame-scope";

export interface PreviewFramePlan {
  compositionId: string;
  scope: string;
  frame: number;
  /** Start time of `frame`; cached frames always render here. */
  frameTime: number;
  /** Whether the request time lies on the frame boundary. */
  onFrame: boolean;
}

/** Where a beauty request lives in the preview cache. */
export function previewFramePlan(request: BeautyFrameRequest): PreviewFramePlan {
  const frameRate = request.composition.frameRate;
  const frame = compositionFrameIndex(request.time, frameRate);
  const frameTime = compositionFrameTime(frame, frameRate);
  return {
    compositionId: request.composition.id,
    scope: previewFrameScope({
      project: request.project,
      composition: request.composition,
      width: request.target.width,
      height: request.target.height,
      antiAliasing: request.antiAliasing,
    }),
    frame,
    frameTime,
    onFrame: Math.abs(frameTime - request.time) < 1e-6,
  };
}

export function idleSlot(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(() => resolve(), { timeout: 100 });
    else setTimeout(resolve, 0);
  });
}

import type { MediaFrameDescriptor, MediaSourceDescriptor } from "./media-descriptors";

export type BlobElementType = "u8" | "u32_le" | "f32_le";

export interface BufferResourceDescriptor {
  element_type: BlobElementType;
  element_count: number;
  byte_length: number;
}

export interface RationalTime {
  kind: "rational";
  value: number;
  scale: number;
}

export interface BinaryRationalTime {
  kind: "binary_rational";
  negative: boolean;
  significand: number;
  exponent: number;
}

export type FrameTime = RationalTime | BinaryRationalTime;

export interface Extent2d {
  width: number;
  height: number;
}

export type CompositionIdentity = string | { utf16_units: number[] };

export interface RationalFrameRate {
  numerator: number;
  denominator: number;
}

export type FrameRate =
  | ({ kind: "rational" } & RationalFrameRate)
  | {
      kind: "binary_ratio";
      numerator: BinaryRationalTime;
      denominator: BinaryRationalTime;
    };

export interface FrameHeaderSlice {
  snapshot_scope: string;
  project_revision: number;
  composition_id: CompositionIdentity;
  time: FrameTime;
  frame_rate: FrameRate;
  target: Extent2d;
  render_target: Extent2d;
  aa: "off" | "fxaa" | "ssaa2x" | "ssaa4x";
  color_pipeline: "linear-hdr-to-srgb-display";
}

export type ResourceContent =
  | { kind: "buffer"; descriptor: BufferResourceDescriptor }
  | { kind: "media_source"; descriptor: MediaSourceDescriptor }
  | { kind: "media_frame"; descriptor: MediaFrameDescriptor };

export type PutResource = ResourceContent & { type: "put_resource"; hash: string };

export type ResourceMessage = PutResource | { type: "evict_resource"; hash: string };

export class FramePlanError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "FramePlanError";
  }
}

import { integer, object, requirePlan, validUnicode } from "./canonical";
import { compositionIdentityToString } from "./composition-identity";
import { validateFrameRate } from "./frame-rate";
import { validateFrameTime } from "./time";
import type { BufferResourceDescriptor } from "./types";

export function validateBufferDescriptor(value: unknown): BufferResourceDescriptor {
  const descriptor = object(value, ["element_type", "element_count", "byte_length"]);
  requirePlan(
    ["u8", "u32_le", "f32_le"].includes(String(descriptor.element_type)),
    "blob_type_mismatch",
    "Unsupported buffer element type",
  );
  const count = integer(descriptor.element_count, 1, 0xffff_ffff);
  const length = integer(descriptor.byte_length, 1, 0xffff_ffff);
  requirePlan(
    count * (descriptor.element_type === "u8" ? 1 : 4) === length,
    "element_count_mismatch",
    "Buffer length does not match its element count",
  );
  return descriptor as unknown as BufferResourceDescriptor;
}

function extent(value: unknown): void {
  const size = object(value, ["width", "height"]);
  integer(size.width, 1, 16_384);
  integer(size.height, 1, 16_384);
}

export function validateFrameHeader(value: unknown): void {
  const header = object(value, [
    "snapshot_scope",
    "project_revision",
    "composition_id",
    "time",
    "frame_rate",
    "target",
    "render_target",
    "aa",
    "color_pipeline",
  ]);
  integer(header.project_revision);
  requirePlan(
    typeof header.snapshot_scope === "string" &&
      validUnicode(header.snapshot_scope) &&
      !header.snapshot_scope.includes("\0") &&
      header.snapshot_scope.length > 0 &&
      new TextEncoder().encode(header.snapshot_scope).length <= 256,
    "invalid_json",
    "Snapshot scope must contain 1..256 valid UTF-8 bytes without NUL",
  );
  compositionIdentityToString(header.composition_id);
  validateFrameTime(header.time);
  validateFrameRate(header.frame_rate);
  extent(header.target);
  extent(header.render_target);
  requirePlan(
    ["off", "fxaa", "ssaa2x", "ssaa4x"].includes(String(header.aa)) &&
      header.color_pipeline === "linear-hdr-to-srgb-display",
    "unknown_variant",
    "Unsupported AA or color pipeline",
  );
}

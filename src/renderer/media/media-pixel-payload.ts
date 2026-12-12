import { requirePlan } from "../frame-plan/canonical";
import { contentResourceHash, contentResourceHashSync } from "../frame-plan/resources";
import type { PutResource } from "../frame-plan/types";

interface BundleResource {
  message: PutResource;
  bytes: Uint8Array;
}

export interface CapturedMediaPixels {
  frame: PutResource;
  pixels: BundleResource;
}

/** Bind already hash-verified resources to their pixel layout. */
export function validateMediaPixelLayout({ frame, pixels }: CapturedMediaPixels): void {
  requirePlan(
    frame.kind === "media_frame" &&
      frame.descriptor.format === "rgba8unorm-srgb" &&
      pixels.message.kind === "buffer" &&
      pixels.message.descriptor.element_type === "u8" &&
      pixels.bytes.length === frame.descriptor.width * frame.descriptor.height * 4 &&
      pixels.bytes.length <= 64 * 1024 * 1024,
    "invalid_resource",
    "Media pixels differ from their frame layout",
  );
}

/** Browser-native SHA-256 keeps large diagnostic payloads off the renderer's JS hashing loop. */
export async function createMediaPixelPayloadAsync(
  frame: PutResource,
  input: Uint8Array,
): Promise<CapturedMediaPixels> {
  const ownedFrame = structuredClone(frame),
    bytes = new Uint8Array(input);
  const content = {
    kind: "buffer" as const,
    descriptor: {
      element_type: "u8" as const,
      element_count: bytes.length,
      byte_length: bytes.length,
    },
  };
  const pixels = {
    message: {
      type: "put_resource" as const,
      ...content,
      hash: await contentResourceHash(content, bytes),
    },
    bytes,
  };
  requirePlan(
    contentResourceHashSync(ownedFrame) === ownedFrame.hash,
    "hash_mismatch",
    "Media frame hash differs",
  );
  const result = { frame: ownedFrame, pixels };
  validateMediaPixelLayout(result);
  return result;
}

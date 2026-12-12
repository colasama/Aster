export type RawFramePixelFormat = "bgra" | "rgba";

export interface RawVideoFrame {
  pixels: ArrayBuffer;
  pixelFormat: RawFramePixelFormat;
}

const BYTES_PER_PIXEL = 4;
const COPY_BYTES_PER_ROW_ALIGNMENT = 256;

export function alignedReadbackBytesPerRow(width: number): number {
  if (!Number.isInteger(width) || width < 1)
    throw new Error("Frame readback width must be a positive integer");
  const rowBytes = width * BYTES_PER_PIXEL;
  return Math.ceil(rowBytes / COPY_BYTES_PER_ROW_ALIGNMENT) * COPY_BYTES_PER_ROW_ALIGNMENT;
}

/** The caller retains this fixed buffer until the entire frame consumer has settled. */
export function validateReadbackDestination(
  destination: ArrayBuffer,
  width: number,
  height: number,
): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Number.isSafeInteger(width * height * BYTES_PER_PIXEL) ||
    !(destination instanceof ArrayBuffer) ||
    destination.byteLength !== width * height * BYTES_PER_PIXEL ||
    Reflect.get(destination, "resizable") === true
  )
    throw new Error("Frame readback destination must be a fixed, exact-sized ArrayBuffer");
}

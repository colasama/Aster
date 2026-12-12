import type { NativePreviewReply } from "./native-preview-client.js";

export const MAX_PREVIEW_READBACK_BYTES = 64 * 1024 * 1024;

export const MAX_CAPTURE_BYTES = 256 * 1024 * 1024;

export interface PreviewCapture {
  type: "capture";
  time: number;
  generation: number;
  format: "png" | "rgba";
  width: number;
  height: number;
}

export interface PreviewReadback {
  sequence: number;
  generation: number;
  time: number | null;
  bytes: number;
}

/** One outstanding reply per process. The binary suffix can contain arbitrary bytes,
 * including newlines, and may share its first chunk with the JSON header. */
export class NativePreviewWire {
  readonly #parts: Buffer[] = [];
  #headerBytes = 0;
  #frame?: Extract<NativePreviewReply, { type: "frame" | "capture" }>;
  #offset = 0;
  constructor(
    readonly readiness: boolean,
    readonly readback?: PreviewReadback | PreviewCapture,
  ) {}

  push(chunk: Buffer): NativePreviewReply | undefined {
    if (!this.#frame) {
      const end = chunk.indexOf(10);
      const header = end < 0 ? chunk : chunk.subarray(0, end);
      this.#headerBytes += header.byteLength;
      if (this.#headerBytes >= (this.readiness ? 2 * 1024 * 1024 : 65536))
        throw new Error("Oversized native preview reply");
      this.#parts.push(header);
      if (end < 0) return;
      const value = JSON.parse(Buffer.concat(this.#parts, this.#headerBytes).toString("utf8"));
      this.#parts.length = 0;
      if (!value || typeof value !== "object" || !("type" in value))
        throw new Error(`Native preview rejected the request: ${JSON.stringify(value)}`);
      if ("rgba" in value || "pixels" in value || "ioSurface" in value)
        throw new Error("Preview header contains a private resource");
      const payload = chunk.subarray(end + 1);
      const expected = this.readback;
      if (!expected) {
        if (value.type === "capture" || "rgba_bytes" in value || payload.length)
          throw new Error("Extra native preview reply bytes");
        return value as NativePreviewReply;
      }
      if (
        value.generation !== expected.generation ||
        value.time !== expected.time ||
        "nt_handle" in value ||
        "surface_sequence" in value
      )
        throw new Error("Invalid native preview readback identity");
      if ("format" in expected) {
        const raw = expected.width * expected.height * 4;
        const size = value.bytes;
        if (
          value.type !== "capture" ||
          value.format !== expected.format ||
          "rgba_bytes" in value ||
          !Number.isSafeInteger(raw) ||
          raw < 4 ||
          raw > MAX_CAPTURE_BYTES ||
          !Number.isSafeInteger(size) ||
          (value.format === "rgba"
            ? size !== raw
            : size < 45 || size > raw + Math.ceil(raw / 100) + 65536)
        )
          throw new Error("Invalid native capture format or extent");
        this.#frame = { ...value, pixels: new Uint8Array(size) };
      } else {
        if (
          value.type !== "frame" ||
          value.sequence !== expected.sequence ||
          !Number.isSafeInteger(expected.bytes) ||
          expected.bytes <= 0 ||
          expected.bytes > MAX_PREVIEW_READBACK_BYTES ||
          value.rgba_bytes !== expected.bytes
        )
          throw new Error("Invalid native preview readback extent");
        this.#frame = { ...value, rgba: new Uint8Array(expected.bytes) };
      }
      chunk = payload;
    }
    const pixels = this.#frame?.type === "capture" ? this.#frame.pixels : this.#frame?.rgba;
    if (!pixels || chunk.byteLength > pixels.byteLength - this.#offset)
      throw new Error("Extra native preview readback bytes");
    pixels.set(chunk, this.#offset);
    this.#offset += chunk.byteLength;
    if (this.#offset !== pixels.byteLength) return;
    if (this.#frame?.type === "capture" && this.#frame.format === "png") {
      const header = Buffer.from(pixels.buffer, pixels.byteOffset, 24);
      if (
        !this.readback ||
        !("format" in this.readback) ||
        header.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
        header.readUInt32BE(12) !== 0x49484452 ||
        header.readUInt32BE(16) !== this.readback.width ||
        header.readUInt32BE(20) !== this.readback.height
      )
        throw new Error("Native PNG header does not match the requested extent");
    }
    return this.#frame;
  }
}

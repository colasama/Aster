import type { NativePreviewFrame, NativePreviewReply } from "./native-preview-client.js";

export const MAX_PREVIEW_READBACK_BYTES = 64 * 1024 * 1024;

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
  #frame?: NativePreviewFrame;
  #offset = 0;
  constructor(
    readonly readiness: boolean,
    readonly readback?: PreviewReadback,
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
      if ("rgba" in value || "ioSurface" in value)
        throw new Error("Preview header contains a private resource");
      const payload = chunk.subarray(end + 1);
      const expected = this.readback;
      if (!expected) {
        if ("rgba_bytes" in value || payload.length)
          throw new Error("Extra native preview reply bytes");
        return value as NativePreviewReply;
      }
      if (
        value.type !== "frame" ||
        value.generation !== expected.generation ||
        value.sequence !== expected.sequence ||
        value.time !== expected.time ||
        "nt_handle" in value ||
        "surface_sequence" in value ||
        !Number.isSafeInteger(expected.bytes) ||
        expected.bytes <= 0 ||
        expected.bytes > MAX_PREVIEW_READBACK_BYTES ||
        value.rgba_bytes !== expected.bytes
      )
        throw new Error("Invalid native preview readback identity or extent");
      this.#frame = { ...value, rgba: new Uint8Array(expected.bytes) };
      chunk = payload;
    }
    const rgba = this.#frame?.rgba;
    if (!rgba || chunk.byteLength > rgba.byteLength - this.#offset)
      throw new Error("Extra native preview readback bytes");
    rgba.set(chunk, this.#offset);
    this.#offset += chunk.byteLength;
    if (this.#offset === rgba.byteLength) return this.#frame;
  }
}

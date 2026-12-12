import { describe, expect, it } from "vitest";
import { MAX_PREVIEW_READBACK_BYTES, NativePreviewWire } from "./native-preview-wire";

const expected = { sequence: 3, generation: 2, time: 1.5, bytes: 8 };
const header = { type: "frame", sequence: 3, generation: 2, time: 1.5, rgba_bytes: 8 };
const line = (value: unknown) => Buffer.from(`${JSON.stringify(value)}\n`);

describe("native preview readback framing", () => {
  it("accepts arbitrary pipe splits, including newline bytes inside RGBA", () => {
    const pixels = Buffer.from([10, 0, 255, 255, 250, 37, 10, 255]);
    const message = Buffer.concat([line(header), pixels]);
    for (let at = 0; at < message.length; at++) {
      const wire = new NativePreviewWire(false, expected);
      expect(wire.push(message.subarray(0, at))).toBeUndefined();
      const frame = wire.push(message.subarray(at));
      expect(frame?.type === "frame" && frame.rgba).toEqual(new Uint8Array(pixels));
    }
  });
  it("rejects mismatched identities, extents, handles and unsolicited payloads", () => {
    for (const patch of [
      { sequence: 4 },
      { time: 0 },
      { generation: 3 },
      { rgba_bytes: 4 },
      { nt_handle: [1] },
      { rgba: [1] },
    ]) {
      expect(() =>
        new NativePreviewWire(false, expected).push(line({ ...header, ...patch })),
      ).toThrow();
    }
    expect(() => new NativePreviewWire(false).push(line(header))).toThrow();
    expect(() =>
      new NativePreviewWire(false, expected).push(Buffer.concat([line(header), Buffer.alloc(9)])),
    ).toThrow();
    const bytes = MAX_PREVIEW_READBACK_BYTES + 4;
    expect(() =>
      new NativePreviewWire(false, { ...expected, bytes }).push(
        line({ ...header, rgba_bytes: bytes }),
      ),
    ).toThrow();
  });
  it("binds explicit captures to the exact format, extent, time and snapshot generation", () => {
    const capture = {
      type: "capture",
      format: "rgba",
      generation: 2,
      time: 3,
      width: 2,
      height: 1,
    } as const;
    const reply = { type: "capture", format: "rgba", generation: 2, time: 3, bytes: 8 };
    const pixels = new Uint8Array([10, 0, 255, 128, 200, 10, 0, 255]);
    const wire = new NativePreviewWire(false, capture);
    expect(wire.push(Buffer.concat([line(reply), pixels.subarray(0, 5)]))).toBeUndefined();
    const frame = wire.push(Buffer.from(pixels.subarray(5)));
    expect(frame?.type === "capture" && frame.pixels).toEqual(pixels);
    for (const patch of [
      { format: "png" },
      { time: 4 },
      { generation: 3 },
      { bytes: 4 },
      { pixels: [] },
      { surface_sequence: 1 },
    ]) {
      expect(() =>
        new NativePreviewWire(false, capture).push(line({ ...reply, ...patch })),
      ).toThrow();
    }
    const png = { ...capture, format: "png" } as const;
    const pngReply = { ...reply, format: "png", bytes: 60 };
    expect(() =>
      new NativePreviewWire(false, png).push(Buffer.concat([line(pngReply), Buffer.alloc(60)])),
    ).toThrow();
    expect(() =>
      new NativePreviewWire(false, png).push(line({ ...pngReply, bytes: 1 << 30 })),
    ).toThrow();
    expect(() => new NativePreviewWire(false).push(line(pngReply))).toThrow();
  });
  it("keeps readiness metadata separate from ordinary reply budgets", () => {
    const ready = line({ type: "ready", rows: "x".repeat(65536) });
    expect(new NativePreviewWire(true).push(ready)?.type).toBe("ready");
    expect(() => new NativePreviewWire(false).push(ready)).toThrow();
    expect(() => new NativePreviewWire(true).push(Buffer.alloc(2 * 1024 * 1024))).toThrow();
  });
});

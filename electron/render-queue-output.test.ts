// @vitest-environment node

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RenderJobManifest } from "../src/core/rendering/render-queue";
import { AtomicRenderOutputPublisher } from "./render-queue-output";

const roots: string[] = [];
const png = Buffer.from("89504e470d0a1a0a0000000d494844520000004000000040", "hex");
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function context(): Promise<{ root: string; manifest: RenderJobManifest }> {
  const root = await mkdtemp(join(tmpdir(), "aster-render-output-"));
  roots.push(root);
  return {
    root,
    manifest: {
      id: "job",
      compositionId: "composition",
      compositionName: "Main",
      projectRevision: 1,
      projectSnapshot: "{}",
      width: 64,
      height: 64,
      frameRate: { numerator: 30_000, denominator: 1_001 },
      startFrame: 10,
      endFrameExclusive: 12,
      priority: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      outputs: [
        {
          id: "sequence",
          kind: "pngSequence",
          destination: join(root, "sequence"),
          fileNamePattern: "frame_[######].png",
        },
        {
          id: "still",
          kind: "still",
          destination: join(root, "poster.png"),
          format: "png",
          frame: 10,
        },
        {
          id: "video",
          kind: "mp4",
          destination: join(root, "movie.mp4"),
          codec: "h264",
          bitrateMbps: 16,
          includeAudio: false,
        },
      ],
    },
  };
}

async function stage(
  publisher: AtomicRenderOutputPublisher,
  root: string,
  manifest: RenderJobManifest,
  ids = ["sequence", "still", "video"],
) {
  const { width, height, frameRate: frame_rate, startFrame } = manifest;
  const size = { width, height };
  const project = { authored_sha256: sha256("{}"), runtime_sha256: sha256("{}") };
  const receipt = { schema_version: 1, status: "passed", project } as const;
  for (const id of ids) {
    const output = join(root, `native-${id}`);
    const frames = id === "still" ? 1 : manifest.endFrameExclusive - startFrame;
    const report = { frames, elapsed_ms: 1 };
    if (id === "video") {
      await writeFile(output, "video");
      const videoReceipt = {
        ...receipt,
        video: { size, frame_rate, bitrate_bps: 16_000_000 },
        report: {
          ...report,
          output,
          output_bytes: 5,
          audio_frames: 0,
          encoder: {
            accepted_frames: frames,
            encoded_frames: frames,
            drain_completed: true,
            cancelled: false,
          },
        },
      };
      await publisher.importNativeOutput(id, output, videoReceipt);
      continue;
    }
    if (id === "sequence") await mkdir(output);
    let journal = "";
    for (let index = 0; index < frames; index++) {
      const member = id === "still" ? null : `frame_${String(index).padStart(6, "0")}.png`;
      await writeFile(member ? join(output, member) : output, png);
      const time = ((startFrame + index) * frame_rate.denominator) / frame_rate.numerator;
      const bits = Buffer.alloc(8);
      bits.writeDoubleBE(time);
      journal += `${JSON.stringify({
        index,
        member,
        time,
        time_bits: bits.toString("hex"),
        rgba_sha256: sha256("rgba"),
        png_sha256: sha256(png),
        bytes: png.length,
      })}\n`;
    }
    const path = `${output}.receipts.jsonl`;
    await writeFile(path, journal);
    const imageReceipt = {
      ...receipt,
      report,
      output,
      size,
      frame_rate,
      format: id === "still" ? "png" : "png-sequence",
      image_receipts: { path, bytes: Buffer.byteLength(journal), frames, sha256: sha256(journal) },
    };
    await publisher.importNativeOutput(id, output, imageReceipt);
  }
}

describe("atomic render output publisher", () => {
  it("retains a recovery backup from an interrupted publication", async () => {
    const { root, manifest } = await context();
    const token = createHash("sha256")
      .update(`${manifest.id}:lease:still`)
      .digest("hex")
      .slice(0, 20);
    const backup = join(root, `.poster.png.aster-${token}.backup`);
    await writeFile(backup, "original recovery bytes");
    const publisher = new AtomicRenderOutputPublisher(manifest, "lease");
    await expect(publisher.prepare()).rejects.toThrow("recovery backup");
    await publisher.cleanup();
    expect(await readFile(backup, "utf8")).toBe("original recovery bytes");
  });
  it("publishes still, sequence, and MP4 only after every staged module completes", async () => {
    const { root, manifest } = await context();
    const publisher = new AtomicRenderOutputPublisher(manifest, "lease");
    await publisher.prepare();
    await stage(publisher, root, manifest);

    await publisher.publish();

    expect(await readFile(join(root, "poster.png"))).toEqual(png);
    expect(await readFile(join(root, "sequence", "frame_000011.png"))).toEqual(png);
    expect(await readFile(join(root, "sequence", "frame_000012.png"))).toEqual(png);
    expect(await readFile(join(root, "movie.mp4"), "utf8")).toBe("video");
  });

  it("does not replace existing destinations when a staged module is incomplete", async () => {
    const { root, manifest } = await context();
    await writeFile(join(root, "poster.png"), "original");
    const publisher = new AtomicRenderOutputPublisher(manifest, "lease");
    await publisher.prepare();
    await stage(publisher, root, manifest, ["still"]);

    await expect(publisher.publish()).rejects.toThrow("sequence");
    expect(await readFile(join(root, "poster.png"), "utf8")).toBe("original");
    await publisher.cleanup();
    expect((await readdir(root)).some((name) => name.includes(".aster-"))).toBe(false);
  });

  it("restores earlier destinations when a later atomic publish precondition fails", async () => {
    const { root, manifest } = await context();
    await writeFile(join(root, "poster.png"), "original");
    await mkdir(join(root, "movie.mp4"));
    const publisher = new AtomicRenderOutputPublisher(manifest, "lease");
    await publisher.prepare();
    await stage(publisher, root, manifest);

    await expect(publisher.publish()).rejects.toThrow("incompatible type");
    expect(await readFile(join(root, "poster.png"), "utf8")).toBe("original");
  });

  it("rolls back a cancellation that arrives during the atomic rename phase", async () => {
    const { root, manifest } = await context();
    const still = manifest.outputs[1];
    if (still.kind !== "still") throw new Error("fixture mismatch");
    const publisher = new AtomicRenderOutputPublisher({ ...manifest, outputs: [still] }, "lease");
    await writeFile(join(root, "poster.png"), "original");
    await publisher.prepare();
    await stage(publisher, root, manifest, ["still"]);

    await expect(publisher.publish(() => !existsSync(join(root, "poster.png")))).rejects.toThrow(
      "cancelled",
    );
    expect(await readFile(join(root, "poster.png"), "utf8")).toBe("original");
  });

  it("rejects traversal patterns and unsupported output modes", async () => {
    const { manifest } = await context();
    const sequence = manifest.outputs[0];
    if (sequence.kind !== "pngSequence") throw new Error("fixture mismatch");
    expect(
      () =>
        new AtomicRenderOutputPublisher(
          { ...manifest, outputs: [{ ...sequence, fileNamePattern: "../frame.png" }] },
          "lease",
        ),
    ).toThrow("plain .png");
    const video = manifest.outputs[2];
    if (video.kind !== "mp4") throw new Error("fixture mismatch");
    expect(
      () =>
        new AtomicRenderOutputPublisher(
          { ...manifest, outputs: [{ ...video, includeAudio: true }] },
          "lease",
        ),
    ).not.toThrow();
    expect(
      () =>
        new AtomicRenderOutputPublisher(
          { ...manifest, outputs: [{ ...video, codec: "h265" }] },
          "lease",
        ),
    ).toThrow("H.264");
  });
});

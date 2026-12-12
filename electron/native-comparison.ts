import { type PreviewOptions, previewCropPixels } from "../src/ai/preview-options.js";
import { compareRgba } from "../src/ai/reference-comparison.js";
import { runMediaProcess } from "./reference-media.js";

interface PngFrame {
  time: number;
  width: number;
  height: number;
  data: string;
}

const IMAGE_BUDGET = 24 * 1024 * 1024;
const PIPE = ["-v", "error", "-nostdin", "-protocol_whitelist", "pipe"];

export async function compareReferenceFrames(
  rendered: readonly PngFrame[],
  references: readonly (PngFrame & { actualTime: number })[],
  options: PreviewOptions,
  signal: AbortSignal,
  ffmpeg: string,
) {
  if (rendered.length !== references.length)
    throw new Error("Comparison sample counts do not match");
  const frames = [];
  let bytes = 0;
  for (const [index, render] of rendered.entries()) {
    signal.throwIfAborted();
    const reference = references[index];
    const { width, height } = render;
    const crop = previewCropPixels(reference.width, reference.height, options.crop);
    if (Math.abs(crop.width / crop.height - width / height) > 2 / Math.min(crop.height, height))
      throw new Error(
        "Reference and composition aspect ratios differ; match composition dimensions before comparing",
      );

    async function decode(frame: PngFrame, filter: string[]) {
      const png = Buffer.from(frame.data, "base64");
      if (
        png.length < 24 ||
        png.readUInt32BE(16) !== frame.width ||
        png.readUInt32BE(20) !== frame.height
      )
        throw new Error("Comparison PNG dimensions do not match the sample");
      const { stdout } = await runMediaProcess(
        ffmpeg,
        [
          ...PIPE,
          "-max_pixels",
          "4194304",
          "-f",
          "png_pipe",
          "-i",
          "pipe:0",
          ...filter,
          "-frames:v",
          "1",
          "-pix_fmt",
          "rgba",
          "-f",
          "rawvideo",
          "pipe:1",
        ],
        signal,
        width * height * 4,
        png,
      );
      if (stdout.length !== width * height * 4) throw new Error("Incomplete comparison frame");
      return stdout;
    }

    const [left, right] = await Promise.all([
      decode(reference, [
        "-vf",
        `format=rgba,crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},scale=${width}:${height}:flags=bilinear`,
      ]),
      decode(render, []),
    ]);
    const { pair, overlay, difference, meanAbsoluteRgbError } = compareRgba(left, right, width);

    async function encode(role: string, pixels: Uint8Array | Uint8ClampedArray, w = width) {
      const { stdout } = await runMediaProcess(
        ffmpeg,
        [
          ...PIPE,
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgba",
          "-s",
          `${w}x${height}`,
          "-i",
          "pipe:0",
          "-frames:v",
          "1",
          "-c:v",
          "png",
          "-f",
          "image2pipe",
          "pipe:1",
        ],
        signal,
        IMAGE_BUDGET,
        Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength),
      );
      const data = stdout.toString("base64");
      bytes += data.length;
      if (bytes > IMAGE_BUDGET)
        throw new Error("Comparison image budget exceeded; request fewer frames or a smaller size");
      return { role, width: w, height, mimeType: "image/png" as const, data };
    }
    const images = await Promise.all([
      encode("reference-left-render-right", pair, 2 * width),
      encode("overlay", overlay),
      encode("absolute-difference", difference),
    ]);
    frames.push({
      requestedReferenceTime: reference.time,
      actualReferenceTime: reference.actualTime,
      renderTime: render.time,
      meanAbsoluteRgbError,
      images,
    });
  }
  return {
    verification: "metrics_only",
    limitation:
      "Display RGB pixel error is not a perceptual similarity score. HDR references require explicit matching color interpretation.",
    frames,
  };
}

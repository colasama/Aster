import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const goldenRoot = join(root, "tests/golden");
const exe = process.platform === "win32" ? ".exe" : "";
export const defaultCli = join(root, "target/release", `aster-render-cli${exe}`);
export const ffprobe = join(root, "build/ffmpeg", `ffprobe${exe}`);
export const mediaArgs = [
  "--ffmpeg",
  join(root, "build/ffmpeg", `ffmpeg${exe}`),
  "--ffprobe",
  ffprobe,
];

export function selectCases(only) {
  const entries = JSON.parse(readFileSync(join(goldenRoot, "cases.json"), "utf8"));
  const ids = new Set();
  const requested = only === undefined ? null : new Set(only.split(",").map((id) => id.trim()));
  const selected = [];
  for (const entry of entries) {
    const { id, frames, tolerance = "gpu" } = entry;
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id))
      throw new Error(`Invalid or duplicate golden ID: ${id}`);
    ids.add(id);
    if (requested && !requested.delete(id)) continue;
    if (
      !frames.length ||
      new Set(frames).size !== frames.length ||
      frames.some((frame) => !Number.isSafeInteger(frame) || frame < 0) ||
      !["exact", "gpu", "decode", "yuv", "perceptual"].includes(tolerance)
    )
      throw new Error(`Invalid frames or tolerance for ${id}`);
    const project = join(goldenRoot, "projects", `${id}.json`);
    const composition = JSON.parse(readFileSync(project, "utf8")).compositions.find(
      (item) => item.id === entry.composition,
    );
    if (!composition) throw new Error(`Missing composition for ${id}`);
    const rate = composition.frameRate.numerator / composition.frameRate.denominator;
    if (!(rate > 0 && Number.isFinite(rate))) throw new Error(`Invalid frame rate for ${id}`);
    selected.push({
      ...entry,
      tolerance,
      project,
      rate,
      frameCount: Math.ceil(composition.duration * rate),
      scale: { ssaa2x: 2, ssaa4x: 4 }[entry.aa] ?? 1,
    });
  }
  if (requested?.size) throw new Error(`Unknown golden case(s): ${[...requested].join(", ")}`);
  if (!selected.length) throw new Error("No golden cases selected");
  return selected;
}

export function frameRequest(entry, frame, size = entry.size) {
  const { scale } = entry;
  return {
    snapshotScope: `golden-${entry.id}`,
    projectRevision: 1,
    compositionId: entry.composition,
    time: frame / entry.rate,
    target: size,
    renderTarget: { width: size.width * scale, height: size.height * scale },
    antiAliasing: entry.aa,
    shadowsEnabled: true,
  };
}

export function frameSettings(entry) {
  return {
    resources: {
      visualization: "beauty",
      locale: "en-US",
      layouts: {},
      surface: {
        revision: 1,
        maxTextureDimension: 4096,
        memoryBudgetMb: 512,
        renderScale: entry.scale,
      },
      maximumRasterDimension: 8192,
      maximumRasterPixels: 67108864,
    },
    selectedLayerId: null,
    shadowMapSize: 1024,
  };
}

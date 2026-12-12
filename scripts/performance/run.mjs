import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import electron from "electron";
import { build } from "vite";
import {
  defaultCli,
  ffprobe,
  frameRequest,
  frameSettings,
  mediaArgs,
  selectCases,
} from "../golden-cases.mjs";

const { values } = parseArgs({
  options: {
    only: { type: "string", default: "minimal-golden,effect-bloom,scene-cloners" },
    "compare-slots": { type: "boolean" },
    "memory-mb": { type: "string", default: "2048" },
    runs: { type: "string", default: "1" },
    height: { type: "string", default: "1080" },
  },
});
const memoryMb = Number(values["memory-mb"]);
if (!Number.isSafeInteger(memoryMb) || memoryMb < 64 || memoryMb > 32768)
  throw new Error("Use --memory-mb 64..32768");
const runs = Number(values.runs),
  height = Number(values.height);
if (!Number.isSafeInteger(runs) || runs < 1 || runs > 10 || ![540, 1080].includes(height))
  throw new Error("Use --runs 1..10 and --height 540 or 1080");
if (!["darwin", "win32"].includes(process.platform))
  throw new Error("Shared preview requires macOS or Windows");
const size = { width: (height * 16) / 9, height };
const entries = selectCases(values.only);
function jsonResult(file, args) {
  const text = execFileSync(file, args, {
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 4 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(text.trim().split("\n").at(-1));
}

function exportClip(entry, frames, work, slots) {
  const out = join(work, `benchmark-${slots ?? "default"}.mp4`);
  const start = performance.now();
  const { status, report, adapter } = jsonResult(defaultCli, [
    "export",
    "--project",
    entry.project,
    "--composition",
    entry.composition,
    "--out",
    out,
    "--width",
    String(size.width),
    "--height",
    String(size.height),
    "--aa",
    entry.aa,
    "--frames",
    String(frames),
    "--no-audio",
    "--benchmark-warmup-frames",
    "4",
    ...(slots ? ["--max-encoder-inflight-frames", String(slots)] : []),
    ...mediaArgs,
  ]);
  const wall = performance.now() - start;
  const [stream] = JSON.parse(
    execFileSync(
      ffprobe,
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-count_frames",
        "-show_entries",
        "stream=nb_read_frames,width,height,duration,codec_name",
        "-of",
        "json",
        out,
      ],
      { encoding: "utf8" },
    ),
  ).streams;
  if (
    status !== "passed" ||
    report.frames !== frames ||
    !report.encoder.drain_completed ||
    report.encoder.encoded_frames !== frames ||
    (process.platform === "darwin" &&
      (report.encoder.retired_gpu_frames !== frames ||
        !(
          report.encoder.peak_gpu_leases >= 1 &&
          report.encoder.peak_gpu_leases <= Math.min(frames, slots ?? 3)
        ))) ||
    Number(stream.nb_read_frames) !== frames ||
    stream.width !== size.width ||
    stream.height !== size.height ||
    stream.codec_name !== "h264" ||
    !(Math.abs(Number(stream.duration) - frames / entry.rate) < 0.001)
  )
    throw new Error("Export verification failed");
  return {
    slots,
    wall,
    adapter,
    frames,
    transport: report.transport,
    encoder: report.encoder.encoder_name,
    peak: report.encoder.peak_inflight_frames,
    elapsed: report.elapsed_ms,
    fps: (frames * 1000) / report.elapsed_ms,
    timings: report.timings,
  };
}

const bundle = await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: join(import.meta.dirname, "canvas.js"), name: "AsterBench", formats: ["iife"] },
  },
});
const code = [bundle]
  .flat()
  .flatMap((result) => result.output)
  .find((chunk) => chunk.isEntry).code;

for (let run = 1; run <= runs; run++) {
  for (const entry of entries) {
    const work = mkdtempSync(join(tmpdir(), "aster-profile-"));
    try {
      const frames = entry.frameCount;
      const modes = ["uncached", "cached", "resident"];
      const offset = (run - 1) % modes.length;
      const order = modes.slice(offset).concat(modes.slice(0, offset));
      if (values["compare-slots"]) {
        if (process.platform !== "darwin") throw new Error("Slot comparison requires VideoToolbox");
        for (let index = 0; index < 3; index++) {
          const slots = 1 + ((offset + index) % 3);
          const video = exportClip(entry, frames, work, slots);
          console.log(JSON.stringify({ id: entry.id, run, size, rate: entry.rate, video }));
        }
        continue;
      }
      writeFileSync(join(work, "canvas.js"), code);
      writeFileSync(
        join(work, "index.html"),
        `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'"><canvas></canvas><script src="./canvas.js"></script>`,
      );
      writeFileSync(
        join(work, "request.json"),
        JSON.stringify({ frame: frameRequest(entry, 0, size), settings: frameSettings(entry) }),
      );
      writeFileSync(
        join(work, "input.json"),
        JSON.stringify({
          id: entry.id,
          project: entry.project,
          rate: entry.rate,
          frames,
          memoryMb,
          seconds: 6,
          order,
        }),
      );
      const video = exportClip(entry, frames, work);
      const preview = jsonResult(electron, [join(import.meta.dirname, "preview.mjs"), work]);
      if (
        preview.adapter.name !== video.adapter.name ||
        preview.adapter.backend !== video.adapter.backend
      )
        throw new Error("Adapter mismatch");
      console.log(
        JSON.stringify({
          id: entry.id,
          run,
          memoryMb,
          size,
          rate: entry.rate,
          order,
          video,
          preview,
        }),
      );
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
}

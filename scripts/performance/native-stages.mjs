// Build examples/iris and the desktop native bridge first. Samples bypass the viewport cache.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { NativePreviewClient } from "../../dist-electron/electron/native-preview-client.js";
import {
  defaultCli,
  ffprobe,
  frameRequest,
  frameSettings,
  mediaArgs,
  root,
  selectCases,
} from "../golden-cases.mjs";

const work = mkdtempSync(join(tmpdir(), "aster-stages-"));
const iris = join(root, "examples/iris/.aster/project.json");
const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const cli = join(work, "aster-render-cli");
const config = {
  cpu: cpus()[0].model,
  platform: process.platform,
  node: process.version,
};
const full = { width: 1920, height: 1080 };
const frames = 120;

function encode(entry) {
  const out = join(work, `${entry.id}.mp4`);
  const text = execFileSync(
    cli,
    [
      "export",
      "--project",
      entry.project,
      "--composition",
      entry.composition,
      "--out",
      out,
      "--width",
      String(full.width),
      "--height",
      String(full.height),
      "--aa",
      entry.aa,
      "--frames",
      String(frames),
      "--no-audio",
      "--benchmark-warmup-frames",
      "4",
      ...mediaArgs,
    ],
    { encoding: "utf8" },
  );
  const { report, adapter, status } = JSON.parse(text.trim().split("\n").at(-1));
  assert.equal(status, "passed");
  const count = execFileSync(
    ffprobe,
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_frames",
      "-show_entries",
      "stream=nb_read_frames",
      "-of",
      "csv=p=0",
      out,
    ],
    { encoding: "utf8" },
  );
  assert.equal(Number(count), frames);
  console.log(
    JSON.stringify({
      kind: "encode",
      ...config,
      id: entry.id,
      adapter: adapter.name,
      frames,
      transport: report.transport,
      elapsed: report.elapsed_ms,
      timings: report.timings,
    }),
  );
  return out;
}

async function measure(entry, size, samples, windowMiB) {
  const request = join(work, "request.json");
  writeFileSync(
    request,
    JSON.stringify({ frame: frameRequest(entry, 0, size), settings: frameSettings(entry) }),
  );
  const client = new NativePreviewClient({
    executable: cli,
    args: [
      "preview-project",
      "--project",
      entry.project,
      "--request",
      request,
      ...mediaArgs,
      ...(windowMiB ? ["--video-decode-window-bytes", String(windowMiB * 1048576)] : []),
    ],
  });
  const rows = [];
  try {
    const ready = await client.ready;
    for (let i = 0; i < samples + 5; i++) {
      const time = (i % entry.frameCount) / entry.rate;
      const start = performance.now();
      const reply = await client.present(time);
      const received = performance.now();
      await client.release(reply.sequence);
      if (i < 5) continue;
      const { preparation, render_ms, share_ms } = reply.timings;
      assert.ok(Number.isFinite(preparation.registry_ms));
      rows.push({
        ...preparation,
        render_ms,
        share_ms,
        native_ms: reply.render_and_share_ms,
        receive_ms: received - start,
        release_ms: performance.now() - received,
      });
    }
    const summary = Object.fromEntries(
      Object.keys(rows[0]).map((key) => {
        const values = rows.map((row) => row[key]).sort((a, b) => a - b);
        return [key, [0.5, 0.95, 1].map((q) => values[Math.ceil(q * values.length) - 1])];
      }),
    );
    const witnesses = [];
    if (windowMiB) {
      for (const frame of [0, 1, 7, 10, 37, 60, 119, 5]) {
        const pixels = await client.capture(ready.generation, frame / entry.rate, "rgba");
        witnesses.push(createHash("sha256").update(pixels).digest("hex"));
      }
    }
    console.log(
      JSON.stringify({
        kind: "preview",
        windowMiB,
        witnesses,
        ...config,
        id: entry.id,
        project: digest(entry.project),
        size,
        adapter: ready.adapter.name,
        samples,
        percentiles: [50, 95, 100],
        summary,
        rows,
      }),
    );
    return witnesses;
  } finally {
    await client.close();
  }
}

try {
  copyFileSync(defaultCli, cli);
  config.cli = digest(cli);
  const title = {
    id: "iris",
    project: iris,
    composition: "iris",
    scale: 1,
    rate: 60,
    frameCount: 600,
    aa: "off",
  };
  const movie = encode(title);
  const doc = JSON.parse(readFileSync(iris, "utf8"));
  const composition = doc.compositions[0];
  const layer = composition.layers[0];
  const vector = (...values) => values.map((value) => ({ mode: "static", value }));
  composition.layers = [
    {
      ...layer,
      kind: "video",
      sourceId: "clip",
      size: [full.width, full.height],
      effects: [],
      transform: {
        position: vector(960, 540, 0),
        anchor: vector(960, 540, 0),
        rotation: vector(0, 0, 0),
        scale: vector(100, 100, 100),
        opacity: vector(100)[0],
      },
    },
  ];
  doc.sources = [
    {
      id: "clip",
      kind: "video",
      name: "Iris",
      mimeType: "video/mp4",
      contentIdentity: `sha256:${digest(movie)}`,
      relativePath: "iris.mp4",
      interpretation: { alpha: "straight", colorSpace: "srgb" },
      duration: frames / title.rate,
      ...full,
      frameRate: composition.frameRate,
    },
  ];
  const project = join(work, "video.json");
  writeFileSync(project, JSON.stringify(doc));
  const video = { ...title, project, id: "video", frameCount: frames };
  if (process.argv.includes("--compare-video")) {
    const baseline = await measure(video, full, frames, 16);
    assert.deepEqual(await measure(video, full, frames, 64), baseline);
  } else {
    for (const entry of [
      title,
      video,
      ...selectCases("effect-camera-lens-blur,scene-particles-mesh"),
    ]) {
      await measure(entry, full, frames);
      await measure(entry, { width: 960, height: 540 }, frames);
    }
    await measure(title, full, 1800);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

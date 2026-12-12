import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ContactSheet,
  type ContactSheetRequest,
  contactSheetLayout,
  contactSheetTimes,
  formatSheetTime,
  GAP,
  LABEL_HEIGHT,
} from "../src/ai/contact-sheet-spec.js";
import { EditError } from "../src/ai/edit-limits.js";
import {
  type PreviewOptions,
  parsePreviewOptions,
  previewCropPixels,
} from "../src/ai/preview-options.js";
import type { AgentPreviewMeasurements as Measurements } from "../src/ai/render-preview.js";
import { captureDocument } from "./author-job.js";
import { authorRuntime, type NativeResources, resolvePlugins } from "./author-runtime.js";
import { preparePreviewSnapshot } from "./native-preview-snapshot.js";
import type { NativeQueueExportRuntime } from "./native-queue-export.js";
import { prepareNativeDocument } from "./native-queue-project.js";

interface Report {
  requestSha256: string;
  samples: Measurements[];
  images: Array<{ width: number; height: number; sha256: string }>;
}

function layout(
  request: ContactSheetRequest,
  times: readonly number[],
  frame: { width: number; height: number },
) {
  const { cellWidth = 320, columns: requested } = request;
  if (
    !Number.isInteger(cellWidth) ||
    cellWidth < 64 ||
    cellWidth > 640 ||
    (requested !== undefined && (!Number.isInteger(requested) || requested < 1 || requested > 16))
  )
    throw new Error("Invalid contact sheet layout");
  const { columns, rows, cellHeight, imageHeight } = contactSheetLayout(
    request,
    times.length,
    frame.height / frame.width,
  );
  const width = columns * (cellWidth + GAP) - GAP;
  const height = rows * (cellHeight + GAP) - GAP;
  const scale = Math.min(cellWidth / frame.width, imageHeight / frame.height);
  const drawWidth = Math.max(1, Math.round(frame.width * scale));
  const drawHeight = Math.max(1, Math.round(frame.height * scale));
  const cells = times.map((time, index) => {
    const left = (index % columns) * (cellWidth + GAP);
    const top = Math.floor(index / columns) * (cellHeight + GAP);
    const x = left + Math.floor((cellWidth - drawWidth) / 2);
    const y = top + LABEL_HEIGHT + Math.floor((imageHeight - drawHeight) / 2);
    return {
      time,
      label: formatSheetTime(time),
      image: { x, y, width: drawWidth, height: drawHeight },
      labelX: left + 2,
      labelY: top + 5,
    };
  });
  return {
    spec: { width, height, cells: cells.map(({ time: _, ...cell }) => cell) },
    metadata: {
      width,
      height,
      columns,
      rows,
      cells: cells.map(({ time, label, image }) => ({ time, label, ...image })),
    },
  };
}

function digest(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex");
}

async function sample(
  directory: string,
  source: unknown,
  count: number,
  signal: AbortSignal,
  runtime: NativeQueueExportRuntime,
  sheet?: ReturnType<typeof layout>,
  args: string[] = [],
) {
  const request = join(directory, "sample.json");
  const out = join(directory, "images");
  const bytes = JSON.stringify({ source, sheet: sheet?.spec });
  await writeFile(request, bytes, { flag: "wx", signal });
  signal.throwIfAborted();
  const report = await new Promise<Report>((accept, reject) => {
    const child = execFile(
      runtime.renderer,
      [
        "sample",
        "--request",
        request,
        "--out",
        out,
        "--ffmpeg",
        runtime.ffmpeg,
        "--ffprobe",
        runtime.ffprobe,
        ...(runtime.compiler ? ["--dxcompiler", runtime.compiler] : []),
        ...args,
      ],
      { windowsHide: true, maxBuffer: 1024 * 1024, killSignal: "SIGKILL" },
      (error, stdout, stderr) => {
        signal.removeEventListener("abort", cancel);
        if (signal.aborted) return reject(signal.reason);
        try {
          if (error && !stdout) throw new Error((stderr || error.message).slice(-2048));
          const result = JSON.parse(stdout);
          if (error)
            throw new EditError(
              result.code ?? "native_sample_failed",
              result.error ?? error.message,
            );
          accept(result);
        } catch (error) {
          reject(error);
        }
      },
    );
    const cancel = () => child.kill("SIGKILL");
    signal.addEventListener("abort", cancel, { once: true });
  });
  if (report.requestSha256 !== digest(bytes) || report.images.length !== (sheet ? 1 : count))
    throw new Error("Native sample receipt does not match its request");
  const images = await Promise.all(
    report.images.map(async ({ sha256, width, height }, index) => {
      const png = await readFile(join(out, `${index}.png`), { signal });
      if (
        digest(png) !== sha256 ||
        png.readUInt32BE(16) !== width ||
        png.readUInt32BE(20) !== height
      )
        throw new Error("Native sample failed verification");
      return { width, height, mimeType: "image/png" as const, data: png.toString("base64") };
    }),
  );
  return { images, samples: report.samples };
}

async function render(
  project: unknown,
  requested: readonly number[] | undefined,
  input: PreviewOptions,
  resources: NativeResources,
  signal: AbortSignal,
  request?: ContactSheetRequest,
) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(125000)]);
  signal.throwIfAborted();
  const options = parsePreviewOptions(input);
  const captured = captureDocument(project);
  const { composition } = captured;
  if (options.layerIds) {
    if (options.layerIds.some((id) => !composition.layers.some((layer) => layer.id === id)))
      throw new Error("Preview isolation references an unknown layer");
    for (const layer of composition.layers) layer.solo = options.layerIds.includes(layer.id);
  }
  if (
    request?.count !== undefined &&
    (!Number.isInteger(request.count) || request.count < 1 || request.count > 64)
  )
    throw new Error("Invalid sheet count");
  const times = request
    ? contactSheetTimes(request, [0, composition.duration])
    : [...(requested ?? [])];
  if (
    times.length < 1 ||
    times.length > (request ? 64 : 12) ||
    times.some((t) => !Number.isFinite(t) || t < 0 || t > composition.duration)
  )
    throw new Error("Preview samples must stay inside the composition");
  const max = request
    ? Math.max(
        64,
        Math.round(
          (request.cellWidth ?? 320) * Math.max(1, composition.height / composition.width),
        ),
      )
    : (options.maxDimension ?? 384);
  const scale = Math.min(1, max / Math.max(composition.width, composition.height));
  const width = Math.max(1, Math.round(composition.width * scale));
  const height = Math.max(1, Math.round(composition.height * scale));
  const crop = previewCropPixels(width, height, options.crop);
  const sheet = request ? layout(request, times, crop) : undefined;
  const snapshotScope = options.layerIds
    ? `isolated:${randomUUID()}`
    : (resources.snapshotScope ?? randomUUID());
  const projectRevision = resources.projectRevision ?? 0;
  const compositionId = composition.id;
  const directory = await mkdtemp(join(tmpdir(), "aster-sample-"));
  try {
    const store = join(directory, "project");
    const plugins = resources.resolvePlugins ?? resolvePlugins;
    let prepared: {
      project: string;
      request: string;
      runtimeArguments?: string[];
      projectSha256?: string;
    };
    if (resources.save) {
      await mkdir(store);
      prepared = await preparePreviewSnapshot({
        directory: store,
        index: 1,
        resolvePlugins: plugins,
        save: resources.save,
        snapshot: {
          snapshotScope,
          projectRevision,
          compositionId,
          time: times[0],
          width,
          height,
          antiAliasing: "off",
          visualization: "beauty",
          memoryBudgetMb: 512,
          projectDocument: JSON.stringify(captured.project),
          runtimeAssets: resources.runtimeAssets,
        },
      });
    } else {
      prepared = await prepareNativeDocument(
        {
          directory: store,
          authorizedPaths: resources.authorizedPaths ?? [],
          resolvePlugins: plugins,
          bundle: resources.bundle,
        },
        captured.project,
        compositionId,
        resources.renderMediaSnapshot,
      );
    }
    const {
      settings,
      plugins: installed,
      unavailableGenerators,
    } = JSON.parse(await readFile(prepared.request, "utf8"));
    const source = {
      kind: "project",
      project: prepared.project,
      projectSha256: prepared.projectSha256 ?? digest(await readFile(prepared.project)),
      settings,
      plugins: installed,
      unavailableGenerators,
      crop,
      frames: times.map((time) => ({
        snapshotScope,
        projectRevision,
        compositionId,
        time,
        target: { width, height },
        renderTarget: { width, height },
        antiAliasing: "off",
        shadowsEnabled: true,
      })),
    };
    const { images, samples } = await sample(
      directory,
      source,
      times.length,
      signal,
      resources.runtime ?? authorRuntime(),
      sheet,
      prepared.runtimeArguments,
    );
    if (samples.length !== times.length) throw new Error("Incomplete native sample measurements");
    return { images, samples, times, sheet };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function nativePreview(
  project: unknown,
  times: readonly number[],
  signal: AbortSignal,
  options: PreviewOptions = {},
  resources: NativeResources = {},
) {
  const result = await render(project, times, options, resources, signal);
  return result.images.map((image, index) => ({
    ...image,
    time: result.times[index],
    renderId: randomUUID(),
    measurements: result.samples[index],
  }));
}

export async function nativeSheet(
  project: unknown,
  request: ContactSheetRequest,
  signal: AbortSignal,
  options: PreviewOptions = {},
  resources: NativeResources = {},
) {
  const { sheet, images, samples, times } = await render(
    project,
    undefined,
    options,
    resources,
    signal,
    request,
  );
  if (!sheet) throw new Error("Missing native contact sheet");
  return {
    ...images[0],
    ...sheet.metadata,
    samples: samples.map((value, index) => ({ time: times[index], ...value })),
  };
}

export async function composeSheet(
  frames: readonly { time: number; actualTime: number; data: string }[],
  request: ContactSheetRequest,
  signal: AbortSignal,
  runtime = authorRuntime(),
) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(125000)]);
  if (
    !frames.length ||
    frames.length > 64 ||
    frames.reduce((sum, f) => sum + f.data.length, 0) > 16 * 1024 * 1024 + 256
  )
    throw new Error("Reference samples exceed budget");
  const directory = await mkdtemp(join(tmpdir(), "aster-reference-"));
  try {
    const images: string[] = [];
    let placement: ReturnType<typeof layout> | undefined;
    for (const frame of frames) {
      const png = Buffer.from(frame.data, "base64");
      placement ??= layout(
        request,
        frames.map((f) => f.actualTime),
        { width: png.readUInt32BE(16), height: png.readUInt32BE(20) },
      );
      const path = join(directory, `${images.length}.png`);
      await writeFile(path, png, { flag: "wx", signal });
      images.push(path);
    }
    if (!placement) throw new Error("Missing reference sheet layout");
    const result = await sample(
      directory,
      { kind: "reference", images },
      frames.length,
      signal,
      runtime,
      placement,
    );
    const sheet: ContactSheet = { ...result.images[0], ...placement.metadata };
    return {
      sheet,
      samples: frames.map(({ time, actualTime }) => ({ requestedTime: time, actualTime })),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

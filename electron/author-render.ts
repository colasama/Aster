import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { EditError } from "../src/ai/edit-limits.js";
import { MAX_RENDER_SNAPSHOT_BYTES } from "../src/core/rendering/render-queue.js";
import { captureDocument, captureJob, type ExportRequest } from "./author-job.js";
import { authorRuntime, type NativeResources, resolvePlugins } from "./author-runtime.js";
import { NativeQueueHostFactory } from "./native-queue-host.js";

export type RenderRequest = ExportRequest | { kind: "preview"; times: number[]; size?: number };

async function publish<T>(
  out: string,
  signal: AbortSignal,
  run: (file: string, directory: string) => Promise<T>,
) {
  signal.throwIfAborted();
  const parent = dirname(out);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".aster-render-"));
  const file = join(staging, basename(out));
  try {
    const metadata = await run(file, staging);
    signal.throwIfAborted();
    // A racing writer must never lose a file, even after a successful render.
    await link(file, out);
    return { out, ...metadata };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export function nativeExport(
  project: unknown,
  out: string,
  request: ExportRequest,
  signal: AbortSignal,
  resources: NativeResources = {},
) {
  const document = captureDocument(project);
  signal = AbortSignal.any([
    signal,
    AbortSignal.timeout(request.kind === "mp4" ? 86400000 : 125000),
  ]);
  return publish(out, signal, async (file, directory) => {
    const item = captureJob(document, file, request, resources);
    const { manifest } = item;
    let complete!: () => void;
    let fail!: (error: unknown) => void;
    const result = new Promise<void>((resolve, reject) => {
      complete = resolve;
      fail = reject;
    });
    const host = new NativeQueueHostFactory({
      temporaryRoot: directory,
      runtime: resources.runtime ?? authorRuntime(),
      bundle: resources.bundle,
      resolvePlugins: resources.resolvePlugins ?? resolvePlugins,
      authorizeMedia: async () => ({
        nativeMediaPaths: resources.authorizedPaths ?? [],
        dispose() {},
      }),
      onError: fail,
    });
    const worker = await host.launch(item, randomUUID(), async (event) => {
      if (event.type === "completed") complete();
      if (event.type === "failed") fail(new EditError(event.error.code, event.error.message));
      if (event.type === "cancelled") fail(signal.reason ?? new Error("Render cancelled"));
    });
    const cancel = () => worker.control("cancel");
    signal.addEventListener("abort", cancel, { once: true });
    try {
      if (signal.aborted) cancel();
      await result;
      const { startFrame, endFrameExclusive, frameRate } = manifest;
      return {
        frames: endFrameExclusive - startFrame,
        startTime: (startFrame * frameRate.denominator) / frameRate.numerator,
        endTime: (endFrameExclusive * frameRate.denominator) / frameRate.numerator,
      };
    } finally {
      signal.removeEventListener("abort", cancel);
      await host.dispose();
    }
  });
}

export async function renderProject(
  bundle: string,
  out: string,
  request: RenderRequest,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const path = join(bundle, "project.json");
  const info = await lstat(path);
  if (
    !(await lstat(bundle)).isDirectory() ||
    !info.isFile() ||
    info.size > MAX_RENDER_SNAPSHOT_BYTES
  )
    throw new Error("Expected a bounded regular project file");
  const project = JSON.parse(await readFile(path, { encoding: "utf8", signal }));
  if (request.kind !== "preview") return nativeExport(project, out, request, signal, { bundle });
  return publish(out, signal, async (file) => {
    const { nativePreview, nativeSheet } = await import("./native-images.js");
    const { times, size } = request;
    if (times.length === 1) {
      const [frame] = await nativePreview(
        project,
        times,
        signal,
        { maxDimension: size ?? 960 },
        { bundle },
      );
      await writeFile(file, Buffer.from(frame.data, "base64"), { flag: "wx" });
      return { width: frame.width, height: frame.height, times, measurements: frame.measurements };
    }
    const sheet = await nativeSheet(project, { times, cellWidth: size }, signal, {}, { bundle });
    await writeFile(file, Buffer.from(sheet.data, "base64"), { flag: "wx" });
    return { width: sheet.width, height: sheet.height, times, samples: sheet.samples };
  });
}

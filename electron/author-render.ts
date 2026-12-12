import { randomUUID } from "node:crypto";
import { link, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { startBackgroundEditor } from "./automation-background.js";

export type RenderRequest =
  | { kind: "preview"; times: number[]; size?: number }
  | { kind: "still"; time: number }
  | { kind: "mp4"; audio: boolean };

type Call = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
type PreviewImage = { data: string; width: number; height: number; measurements?: unknown };

async function preview(
  call: Call,
  baseRevision: number,
  path: string,
  { times, size }: Extract<RenderRequest, { kind: "preview" }>,
) {
  const workspace = await call<{
    workspaceId: string;
    workspaceRevision: number;
    state: string;
    error?: { message: string };
  }>("execute_aster_code", { baseRevision, code: "return null;" });
  if (workspace.state !== "succeeded")
    throw new Error(workspace.error?.message ?? "Could not prepare the preview workspace");

  const result = await call<{
    frames?: PreviewImage[];
    sheet?: PreviewImage;
    samples?: unknown[];
    warnings?: unknown[];
  }>("render_preview", {
    workspaceId: workspace.workspaceId,
    workspaceRevision: workspace.workspaceRevision,
    ...(times.length === 1
      ? { times, maxDimension: size ?? 960 }
      : { contactSheet: { times, cellWidth: size } }),
  });
  const image = result.sheet ?? result.frames?.[0];
  if (!image?.data) throw new Error("Preview renderer returned no image");
  await writeFile(path, Buffer.from(image.data, "base64"), { flag: "wx" });
  return {
    width: image.width,
    height: image.height,
    times,
    measurements: image.measurements,
    samples: result.samples,
    warnings: result.warnings,
  };
}

async function render(
  call: Call,
  baseRevision: number,
  path: string,
  request: Exclude<RenderRequest, { kind: "preview" }>,
) {
  const { jobId } = await call<{ jobId: string }>("render", {
    action: "export",
    path,
    baseRevision,
    outputKind: request.kind,
    ...(request.kind === "still"
      ? { range: "currentFrame", time: request.time }
      : { range: "composition", includeAudio: request.audio }),
  });
  while (true) {
    const job = await call<{
      timedOut?: boolean;
      status: string;
      error?: { message: string };
      range: { frames: number; startTime: number; endTime: number };
    }>("render", { action: "wait", jobId, analyze: false });
    if (job.timedOut) continue;
    if (job.status !== "completed") throw new Error(job.error?.message ?? `Render ${job.status}`);
    return job.range;
  }
}

async function runEditor(
  bundle: string,
  path: string,
  request: RenderRequest,
  signal: AbortSignal,
) {
  const editor = await startBackgroundEditor(
    process.versions.electron ? process.execPath : createRequire(import.meta.url)("electron"),
    process.versions.electron ? [] : [resolve(import.meta.dirname, "../..")],
  );
  const clientId = randomUUID();
  const call: Call = async (name, args) => {
    const response = await fetch(`http://127.0.0.1:${editor.port}/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, name, arguments: args }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(125_000)]),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? `Editor request failed (${response.status})`);
    return body.result;
  };
  try {
    const live = await call<{ projectRevision: number }>("get_editor_context", {});
    const { projectRevision } = await call<{ projectRevision: number }>("open_project", {
      path: bundle,
      baseRevision: live.projectRevision,
    });
    return request.kind === "preview"
      ? await preview(call, projectRevision, path, request)
      : await render(call, projectRevision, path, request);
  } finally {
    await editor.close();
  }
}

export async function renderProject(
  bundle: string,
  out: string,
  request: RenderRequest,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const parent = dirname(out);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".aster-render-"));
  const file = join(staging, basename(out));
  try {
    const metadata = await runEditor(bundle, file, request, signal);
    signal.throwIfAborted();
    // Publish a complete file atomically, even if another render selected the same name.
    await link(file, out);
    return { out, ...metadata };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

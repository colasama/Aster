import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { SceneInspection } from "../src/ai/render-preview.js";

const run = promisify(execFile);

/** This query reads only the private document. No media or plugin execution is required. */
export async function inspectScene(renderer: string, input: SceneInspection, signal: AbortSignal) {
  const { compositionId, revision, time, projectDocument } = input;
  if (
    typeof compositionId !== "string" ||
    !compositionId ||
    compositionId.length > 4096 ||
    !Number.isFinite(time) ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof projectDocument !== "string" ||
    Buffer.byteLength(projectDocument) > 67108864
  )
    throw new Error("Invalid native scene inspection");
  signal.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), "aster-query-"));
  try {
    const path = join(directory, "project.json");
    await writeFile(path, projectDocument, { flag: "wx", signal });
    const { stdout } = await run(
      renderer,
      [
        "query",
        "--project",
        path,
        `--composition=${compositionId}`,
        "--time",
        String(time),
        "--revision",
        String(revision),
        "--instances",
      ],
      { signal, timeout: 30000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    );
    const result = JSON.parse(stdout);
    if (
      result.type !== "geometry" ||
      result.composition_id !== compositionId ||
      result.revision !== revision ||
      result.time !== time ||
      !Array.isArray(result.instances)
    )
      throw new Error("Native scene result does not match its request");
    return result.instances as unknown[];
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

import { isDeepStrictEqual } from "node:util";
import type { SourceLocation } from "../../src/core/session/source-protocol";
import type { Project } from "../../src/core/types";
import { compileSource } from "../compiler";
import { applyChanges, type Change, changes, child, rebaseSource } from "./changes";
import { addComposition, compositionModule, exportSource, projectModule } from "./export";

export { rebaseSource } from "./changes";
export { exportSource, sourceSupportFiles } from "./export";

type Files = Record<string, string>;
type Compilation = Awaited<ReturnType<typeof compileSource>>;

export interface SourceBuild {
  files: Files;
  project: Project;
  raw: Project;
  locations: SourceLocation[];
}

const overrides = "overrides.json";

function build(files: Files, { project: raw, locations }: Compilation): SourceBuild {
  let project = raw;
  if (files[overrides] !== undefined) {
    try {
      const edits = JSON.parse(files[overrides]);
      if (!Array.isArray(edits)) throw new Error("Expected an array of changes");
      if (edits.length) project = applyChanges(raw, edits);
    } catch (error) {
      throw new Error(`${overrides} — ${error instanceof Error ? error.message : error}`);
    }
  }
  return { files: { ...files }, raw, project, locations };
}

/** Reserve the literal compiler fast path for larger imported documents. */
export async function exportEditableSource(project: Project): Promise<Files> {
  if (
    project.compositions.length <= 24 &&
    project.compositions.reduce((n, c) => n + c.layers.length, 0) <= 128
  ) {
    const files = exportSource(project, true);
    const candidate = await compileSource(files).catch(() => undefined);
    if (candidate && !changes(project, candidate.project).length) return files;
  }
  return exportSource(project);
}

export async function readSource(files: Files): Promise<SourceBuild> {
  return build(files, await compileSource(files));
}

export async function writeSource(
  files: Files,
  base: SourceBuild,
  edited: Project,
  previous = base.project,
) {
  const current = isDeepStrictEqual(files, base.files) ? base : await readSource(files);
  const target = rebaseSource(previous, edited, current.project);
  const delta = changes(current.project, target);
  if (!delta.length) return { files, build: current };

  const updated = { ...files };
  let compiled: Compilation = { project: current.raw, locations: current.locations };
  let remaining: Change[] | undefined;
  const patched = generatedModules(current, target, delta);
  for (const [file, replacements] of literalPatches(current, delta))
    patched[file] ??= replace(files[file], replacements);
  if (Object.keys(patched).length) {
    // A literal can also feed a computed property. Only commit the source edit if
    // recompilation proves it affects exactly the requested fields.
    const candidate = await compileSource({ ...files, ...patched }).catch(() => undefined);
    if (candidate) {
      const residual = changes(candidate.project, target);
      if (!residual.length || matchesEdits(current.raw, candidate.project, delta)) {
        Object.assign(updated, patched);
        compiled = candidate;
        remaining = residual;
      }
    }
  }
  remaining ??= changes(current.raw, target);
  if (remaining.length || overrides in files)
    updated[overrides] = `${JSON.stringify(remaining, null, 2)}\n`;
  const result = build(updated, compiled);
  if (remaining.length && changes(result.project, target).length)
    throw new Error("Could not verify source changes");
  return { files: updated, build: result };
}

// Full rewrites are safe only while a module matches Aster's original printer byte for byte.
// Retain removed files on disk so undo can reconnect them without deleting user code.
function generatedModules(
  { files, raw, locations }: SourceBuild,
  target: Project,
  delta: Change[],
): Files {
  const result: Files = {};
  const paths = new Map(
    locations
      .filter((loc) => !loc.layerId && !loc.path)
      .map((loc) => [loc.compositionId, loc.file]),
  );
  const changed = new Set(delta.map(({ path }) => path[1]));
  const byId = new Map(target.compositions.map((c) => [c.id, c]));
  for (const composition of raw.compositions) {
    const file = paths.get(composition.id);
    const next = byId.get(composition.id);
    if (!file || !next || !changed.has(composition.id)) continue;
    const compact = files[file].startsWith("import { scene");
    if (files[file] === compositionModule(composition, compact))
      result[file] = compositionModule(next, compact);
  }
  if (delta.some(({ path }) => path[0] !== "compositions" || path.length <= 2)) {
    const original = raw.compositions.map((c) => paths.get(c.id) ?? "");
    const compact = files["project.ts"].startsWith("import { project }");
    if (files["project.ts"] === projectModule(raw, original, compact)) {
      const modules = { ...files };
      const refs = target.compositions.map(
        (c) => paths.get(c.id) ?? addComposition(modules, c, compact),
      );
      for (const file of refs) if (!(file in files)) result[file] = modules[file];
      result["project.ts"] = projectModule(target, refs, compact);
    }
  }
  return result;
}

function matchesEdits(raw: Project, compiled: Project, delta: Change[]) {
  const intended = new Set(delta.map((edit) => JSON.stringify(edit)));
  return changes(raw, compiled).every((edit) => intended.has(JSON.stringify(edit)));
}

function sourceKey({ compositionId, layerId, path }: SourceLocation) {
  return JSON.stringify([compositionId, layerId, path]);
}

function literalKey(raw: Project, { path, before, value }: Change) {
  if (
    path[0] !== "compositions" ||
    typeof value !== typeof before ||
    !["number", "string", "boolean"].includes(typeof value)
  )
    return;
  const layer = path[2] === "layers";
  const parts: (string | number)[] = [];
  let node: unknown = raw;
  for (const key of path) {
    if (Array.isArray(node) && typeof key === "string")
      parts.push(node.findIndex((item) => item.id === key));
    else {
      if (typeof key === "string" && key.includes(".")) return;
      parts.push(key);
    }
    node = child(node, key);
  }
  if (node !== before) return;
  return JSON.stringify([
    path[1],
    layer ? path[3] : undefined,
    parts.slice(layer ? 4 : 2).join("."),
  ]);
}

interface Patch {
  start: number;
  end: number;
  text: string;
}

function literalPatches({ locations, raw, files }: SourceBuild, delta: Change[]) {
  const patches = new Map<string, Patch[]>();
  const layerIds = new Set(delta.map(({ path }) => (path[2] === "layers" ? path[3] : undefined)));
  const fields = new Map(
    locations
      .filter((loc) => loc.path && layerIds.has(loc.layerId))
      .map((loc) => [sourceKey(loc), loc]),
  );
  for (const edit of delta) {
    const key = literalKey(raw, edit);
    const location = key && fields.get(key);
    if (!location) continue;
    const { file, start, end } = location;
    if (typeof edit.value === "number" && files[file].slice(start, end).includes("/")) continue;
    let text = JSON.stringify(edit.value);
    if (typeof edit.value === "string" && files[file][start] === "'")
      text = `'${text.slice(1, -1).replace(/'/g, "\\'")}'`;
    const list = patches.get(file) ?? [];
    list.push({ start, end, text });
    patches.set(file, list);
  }
  return patches;
}

function replace(source: string, patches: Patch[]) {
  let offset = 0;
  const chunks = [];
  for (const { start, end, text } of patches.sort((a, b) => a.start - b.start)) {
    if (start < offset) return source;
    chunks.push(source.slice(offset, start), text);
    offset = end;
  }
  return chunks.join("") + source.slice(offset);
}

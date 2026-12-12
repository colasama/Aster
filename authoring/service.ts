import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyOperations, type Operation } from "../src/core/editing/operations";
import { validateProjectDocument } from "../src/core/project/validation/document";
import type { SourceItem, SourceRequest, SourceResult } from "../src/core/session/source-protocol";
import type { Project } from "../src/core/types";
import { checkSourceTypes } from "./compiler";
import {
  exportEditableSource,
  exportSource,
  readSource,
  type SourceBuild,
  sourceSupportFiles,
  writeSource,
} from "./roundtrip";
import {
  assets,
  bundleDirectory,
  emptyDirectory,
  fingerprint,
  readFiles,
  withSourceWriteLock,
  writeDocument,
  writeFiles,
} from "./source-files";

const starter = `import { fadeIn, project, scene, text } from "@aster/core";

export default project("show", {
  name: "Untitled",
  compositions: [
    scene("main", {
      duration: 5,
      layers: [
        text("title", {
          text: "Aster",
          position: [960, 540],
          opacity: fadeIn(),
          textStyle: { fontSize: 128 },
        }),
      ],
    }),
  ],
});
`;

interface Version {
  root: string;
  fingerprint: string;
  revision: string;
  build: SourceBuild;
}

export type WorkerRequest = SourceRequest & { mediaRoot?: string };

function stale(): never {
  throw new Error("The source changed on disk. Refresh before saving this edit.");
}

function result({ root, revision, build }: Version): SourceResult {
  const { project, files } = build;
  return {
    root,
    revision,
    bundle: join(root, ".aster"),
    name: project.name,
    compositions: project.compositions.length,
    layers: project.compositions.reduce((n, c) => n + c.layers.length, 0),
    files: Object.keys(files).sort(),
    overrides: files["overrides.json"] ? JSON.parse(files["overrides.json"]).length : 0,
  };
}

function readModule(current: Version, request: Extract<SourceRequest, { type: "read" }>) {
  const { files, locations } = current.build;
  const { file, compositionId, layerId } = request;
  const matches = locations.filter((loc) => loc.compositionId === compositionId);
  const name =
    file ??
    matches.find((loc) => loc.layerId === layerId)?.file ??
    matches[0]?.file ??
    "project.ts";
  if (!Object.hasOwn(files, name)) throw new Error(`Unknown source module: ${name}`);
  return {
    file: name,
    text: files[name],
    locations: locations.filter((loc) => loc.file === name && !loc.path),
  };
}

function inspect(version: Version, request: Extract<SourceRequest, { type: "inspect" }>) {
  const { compositionId, layerId, offset } = request;
  const { project, locations } = version.build;
  const sites = new Map(
    locations.filter((l) => !l.path).map((l) => [JSON.stringify([l.compositionId, l.layerId]), l]),
  );
  const items: SourceItem[] = [];
  const pageSize = 32;
  let total = 0;
  function add(item: SourceItem) {
    if (total++ < offset || items.length >= pageSize) return;
    const site = sites.get(
      JSON.stringify(item.compositionId ? [item.compositionId, item.id] : [item.id, undefined]),
    );
    if (site) {
      item.file = site.file;
      item.line = site.line;
    }
    items.push(item);
  }
  for (const c of project.compositions) {
    if (compositionId && compositionId !== c.id) continue;
    if (!compositionId && !layerId)
      add({ id: c.id, name: c.name, kind: "composition", layers: c.layers.length });
    else
      for (const layer of c.layers)
        if (!layerId || layer.id === layerId)
          add({ id: layer.id, name: layer.name, kind: layer.kind, compositionId: c.id });
  }
  if (layerId && total === 0) throw new Error(`Unknown layer: ${layerId}`);
  if (compositionId && !project.compositions.some((c) => c.id === compositionId))
    throw new Error(`Unknown composition: ${compositionId}`);
  return {
    ...result(version),
    items,
    nextOffset: total > offset + pageSize ? offset + pageSize : undefined,
  };
}

function replay(project: Project, request: Extract<SourceRequest, { type: "sync" }>) {
  let next = project;
  for (const batch of request.batches) {
    next = applyOperations(
      { ...next, activeCompositionId: batch.compositionId },
      batch.operations as Operation[],
    );
  }
  return next;
}

async function readDocument(bundle: string) {
  return validateProjectDocument(JSON.parse(await readFile(join(bundle, "project.json"), "utf8")));
}

export class SourceService {
  // Retain the base revision of an in-flight edit across a watcher refresh.
  #versions: Version[] = [];
  // While a merge is being installed, queued GUI edits still refer to the
  // pre-merge document. Rebase those edits from the exact state the user saw.
  #local?: { root: string; revision: string; project: Project };

  async #load(root: string) {
    const files = await readFiles(root);
    const key = fingerprint(files);
    const cached = this.#versions.find((entry) => entry.root === root && entry.fingerprint === key);
    const build = cached?.build ?? (await readSource(files));
    return this.#version(root, build, key);
  }

  async #version(
    root: string,
    build: SourceBuild,
    key = fingerprint(build.files),
  ): Promise<Version> {
    const media = await assets(build.project, [root]);
    return { root, build, fingerprint: key, revision: fingerprint({ source: key, media }) };
  }

  async #finish(version: Version, publish = true) {
    const { root, revision, build } = version;
    if (publish) {
      const bundle = await bundleDirectory(root);
      await assets(build.project, [root], bundle, true);
      await writeDocument(bundle, build.project);
    }
    this.#versions = [
      version,
      ...this.#versions.filter((item) => item.root !== root || item.revision !== revision),
    ].slice(0, 3);
    return result(version);
  }

  async #create(root: string, files: Record<string, string>, mediaRoots: string[]) {
    await emptyDirectory(root);
    const inputs = Object.fromEntries(
      Object.entries(files).filter(([file]) => file !== "sdk.d.ts" && file !== "tsconfig.json"),
    );
    const build = await readSource(inputs);
    await assets(build.project, mediaRoots, root);
    const version = await this.#version(root, build);
    await writeFiles(
      root,
      {},
      { ".gitignore": "/.aster/\n/.aster.aster-lock\n", ...sourceSupportFiles(), ...inputs },
    );
    return this.#finish(version);
  }

  async request(request: WorkerRequest): Promise<SourceResult> {
    const { root, mediaRoot } = request;
    const media = mediaRoot ? [mediaRoot] : [];
    switch (request.type) {
      case "init":
        return this.#create(root, { "project.ts": starter }, []);
      case "convert":
        return this.#create(root, exportSource(await readDocument(request.bundle)), [
          request.bundle,
        ]);
      case "fork": {
        const previous = await this.#load(request.previousRoot);
        if (previous.revision !== request.revision) stale();
        return this.#create(root, previous.build.files, [request.previousRoot]);
      }
      case "create": {
        const document = mediaRoot
          ? await readDocument(mediaRoot)
          : validateProjectDocument(request.document);
        if (request.previousBundle) media.push(request.previousBundle);
        return this.#create(
          root,
          await exportEditableSource({ ...document, commandLog: [] }),
          media,
        );
      }
    }

    if (request.type === "read") {
      const cached = this.#versions.find((v) => v.root === root && v.revision === request.revision);
      if (cached) return { ...result(cached), source: readModule(cached, request) };
    }
    const current = await this.#load(root);
    switch (request.type) {
      case "inspect":
        return inspect(current, request);
      case "build":
        return request.revision === current.revision ? result(current) : this.#finish(current);
      case "check":
        checkSourceTypes(current.build.files);
        return this.#finish(current, false);
      case "snapshot": {
        const summary = await this.#finish(current);
        await emptyDirectory(request.destination);
        await assets(current.build.project, [root], request.destination);
        await writeDocument(request.destination, current.build.project);
        return { ...summary, bundle: request.destination };
      }
      case "read": {
        if (request.revision !== current.revision) stale();
        return { ...result(current), source: readModule(current, request) };
      }
      case "edit": {
        if (request.revision !== current.revision) stale();
        const { file, text } = request;
        if (!Object.hasOwn(current.build.files, file)) throw new Error("Unknown source file");
        const build = await readSource({ ...current.build.files, [file]: text });
        return this.#commit(current, build);
      }
      case "sync":
      case "restore":
      case "replace": {
        const merged = Boolean(request.unmerged || current.revision !== request.revision);
        const previous = request.unmerged
          ? this.#local
          : current.revision === request.revision
            ? current
            : this.#versions.find((v) => v.root === root && v.revision === request.revision);
        if (!previous || previous.root !== root || previous.revision !== request.revision) stale();
        const base = "build" in previous ? previous.build.project : previous.project;
        let edited: Project;
        if (request.type === "sync") edited = replay(base, request);
        else if (request.type === "restore") {
          const changed = new Map(
            (request.compositions as Project["compositions"]).map((c) => [c.id, c]),
          );
          edited = { ...base, compositions: base.compositions.map((c) => changed.get(c.id) ?? c) };
        } else
          edited = mediaRoot
            ? await readDocument(mediaRoot)
            : validateProjectDocument(request.document);
        const { build } = await writeSource(current.build.files, current.build, edited, base);
        if (request.type === "replace")
          await assets(build.project, [root, ...media, await bundleDirectory(root)], root);
        const result = await this.#commit(current, build);
        this.#local = merged ? { root, revision: result.revision, project: edited } : undefined;
        return { ...result, merged };
      }
    }
  }

  async #commit(current: Version, build: SourceBuild) {
    const { root } = current;
    const version = await this.#version(root, build);
    return withSourceWriteLock(root, async () => {
      if (fingerprint(await readFiles(root)) !== current.fingerprint) stale();
      await writeFiles(root, current.build.files, build.files);
      return this.#finish(version);
    });
  }
}

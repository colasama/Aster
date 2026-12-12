import { createHash, randomUUID } from "node:crypto";
import { constants, lstatSync } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Project } from "../src/core/types";
import { validatePersistedMediaImports } from "../src/importers/media-import-persistence-codec";

type Files = Record<string, string>;

export async function emptyDirectory(root: string) {
  await mkdir(root, { recursive: true });
  if ((await readdir(root)).some((name) => name !== ".DS_Store"))
    throw new Error("Choose an empty directory for the new project");
}

export async function readFiles(root: string): Promise<Files> {
  const files: Files = {};
  let count = 0;
  let bytes = 0;
  async function scan(prefix: string) {
    for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
      const name = entry.name;
      if (name.startsWith(".") || name === "node_modules" || name === "assets") continue;
      const file = prefix + name;
      if (entry.isDirectory()) {
        await scan(`${file}/`);
        continue;
      }
      if (file !== "overrides.json" && (!name.endsWith(".ts") || name.endsWith(".d.ts"))) continue;
      if (!entry.isFile() || name.includes("\\")) throw new Error(`Invalid source file: ${file}`);
      const path = join(root, file);
      bytes += (await lstat(path)).size;
      if (++count > 1024 || bytes > 64 * 1024 * 1024)
        throw new Error("Source project exceeds 1024 files or 64 MiB");
      files[file] = await readFile(path, "utf8");
    }
  }
  await scan("");
  if (!files["project.ts"]) throw new Error("Missing project.ts");
  return files;
}

export function fingerprint(files: Files) {
  const hash = createHash("sha256");
  for (const file of Object.keys(files).sort())
    hash.update(file).update("\0").update(files[file]).update("\0");
  return hash.digest("hex");
}

async function directory(root: string, relative: string, create: boolean) {
  let dir = root;
  if (relative === ".") return root;
  for (const name of relative.split("/")) {
    if (!name || name === "." || name === ".." || /[\\:]/.test(name))
      throw new Error(`Unsafe project path: ${relative}`);
    dir = join(dir, name);
    if (create) await mkdir(dir, { recursive: true });
    if (!(await lstat(dir)).isDirectory())
      throw new Error(`Invalid project directory: ${relative}`);
  }
  return dir;
}

export async function bundleDirectory(root: string) {
  return directory(root, ".aster", true);
}

function existing(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error(`Expected a regular file: ${file}`);
  return info;
}

// Stage next to the target so each rename is atomic. Restore earlier files when
// a later target was concurrently edited, without replacing the external edit.
export async function writeFiles(root: string, before: Files, after: Files) {
  const staged: { path: string; temp: string; name: string; value: string }[] = [];
  const committed: typeof staged = [];
  try {
    for (const [name, value] of Object.entries(after)) {
      if (before[name] === value) continue;
      if (name.includes("\\") || name.includes(":") || name.startsWith("/"))
        throw new Error("Invalid project file");
      const dir = await directory(root, dirname(name).replaceAll("\\", "/"), true);
      const temp = join(dir, `.aster-write-${randomUUID()}`);
      await writeFile(temp, value, { flag: "wx" });
      staged.push({ path: join(root, name), temp, name, value });
    }
    for (const item of staged) {
      const old = existing(item.path) ? await readFile(item.path, "utf8") : undefined;
      if (old !== before[item.name])
        throw new Error(`${item.name} changed while saving. Retry the edit.`);
      await rename(item.temp, item.path);
      committed.push(item);
    }
  } catch (error) {
    for (const { path, name, value, temp } of committed.reverse()) {
      if (!existing(path) || (await readFile(path, "utf8")) !== value) continue;
      if (before[name] === undefined) await rm(path);
      else {
        await writeFile(temp, before[name], { flag: "wx" });
        await rename(temp, path);
      }
    }
    throw error;
  } finally {
    await Promise.all(staged.map(({ temp }) => rm(temp, { force: true })));
  }
}

export async function writeDocument(bundle: string, project: Project) {
  const path = join(bundle, "project.json");
  const value = `${JSON.stringify(project)}\n`;
  const previous = existing(path);
  const recovery = existing(join(bundle, "project.autosave.json"));
  const before: Files = {};
  if (previous) before["project.json"] = await readFile(path, "utf8");
  if (before["project.json"] === value) return;
  await writeFiles(bundle, before, { "project.json": value });
  // A cache rebuild must not make a newer crash recovery appear stale to Rust.
  if (recovery && (!previous || recovery.mtimeMs > previous.mtimeMs))
    await utimes(path, recovery.atimeMs / 1000, (recovery.mtimeMs - 1) / 1000);
}

function referencedAssets(project: Project) {
  const files = new Set<string>();
  for (const source of project.sources) {
    if (source.runtimeUrl || source.dataUrl || "resolvedPath" in source)
      throw new Error("Use project-relative footage paths in source projects");
    if (source.relativePath) files.add(source.relativePath);
  }
  if ("mediaImports" in project && project.mediaImports) {
    const media = validatePersistedMediaImports(project.mediaImports);
    for (const payload of media.payloads) {
      for (const storage of "frames" in payload
        ? payload.frames.map((frame) => frame.storage)
        : [payload.storage]) {
        if (storage.kind !== "relative" || storage.resolvedPath)
          throw new Error("Media imports must reference project assets");
        files.add(storage.relativePath);
      }
    }
  }
  return files;
}

export async function assets(
  project: Project,
  roots: string[],
  destination?: string,
  replace = false,
) {
  const hash = createHash("sha256");
  for (const file of referencedAssets(project)) {
    if (
      !/^assets\//.test(file) ||
      /[\\:]/.test(file) ||
      file.split("/").some((name) => !name || name === "." || name === "..")
    )
      throw new Error(`Invalid project asset: ${file}`);
    const relative = dirname(file).replaceAll("\\", "/");
    let source: { info: import("node:fs").Stats; path: string } | undefined;
    for (const root of roots) {
      const path = join(root, file);
      const info = existing(path);
      if (!info) continue;
      await directory(root, relative, false);
      source = { info, path };
      break;
    }
    if (!source) throw new Error(`Missing project asset: ${file}`);
    const { info, path } = source;
    hash.update(JSON.stringify([file, info.size, info.mtimeMs]));
    if (!destination || path === join(destination, file)) continue;
    const dir = await directory(destination, relative, true);
    const target = join(destination, file);
    const current = existing(target);
    if (
      current &&
      (!replace || (current.size === info.size && Math.abs(current.mtimeMs - info.mtimeMs) < 0.001))
    )
      continue;
    const temp = join(dir, `.aster-copy-${randomUUID()}`);
    try {
      await copyFile(path, temp, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
      await utimes(temp, info.atimeMs / 1000, info.mtimeMs / 1000);
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }
  return hash.digest("hex");
}

// Register before scanning. Two concurrent writers can both back off, but cannot
// both enter. Each owns a unique claim so stale cleanup cannot unlink a new lock.
export async function withSourceWriteLock<T>(root: string, write: () => Promise<T>): Promise<T> {
  const dir = await bundleDirectory(root);
  const claim = `.writer-${process.pid}-${randomUUID()}`;
  const path = join(dir, claim);
  await writeFile(path, "", { flag: "wx" });
  try {
    for (const file of await readdir(dir)) {
      const match = /^\.writer-(\d+)-[a-f0-9-]{36}$/u.exec(file);
      if (!match || file === claim) continue;
      try {
        process.kill(Number(match[1]), 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
        await rm(join(dir, file), { force: true });
        continue;
      }
      throw new Error("Another process is saving this source project. Retry the edit.");
    }
    return await write();
  } finally {
    await rm(path, { force: true });
  }
}

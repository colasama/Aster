import { lstat, realpath } from "node:fs/promises";
import { extname, join } from "node:path";
import { NativeQueueAssetStore } from "./native-queue-assets.js";
import type { NativeQueueDocument } from "./native-queue-media.js";

interface Storage {
  kind: string;
  relativePath: string;
  byteIdentity: string;
  resolvedPath?: string;
}
export interface BundleImports {
  version: number;
  entries: { sourceId: string; payloadId: string }[];
  payloads: { id: string; kind: string; storage: Storage; frames?: { storage: Storage }[] }[];
}

/** Only the host can choose a bundle. The document cannot grant access to arbitrary paths. */
export async function freezeBundleMedia(
  directory: string,
  root: string,
  document: NativeQueueDocument,
  imports?: BundleImports,
) {
  if (!(await lstat(root)).isDirectory()) throw new Error("Expected a regular project directory");
  const base = await realpath(root);
  const paths = new Map<string, string>();
  const sources = new Set(document.sources.map((s) => s.id));
  if (
    imports &&
    (imports.version !== 1 || !Array.isArray(imports.entries) || !Array.isArray(imports.payloads))
  )
    throw new Error("Invalid bundle media catalog");
  const entries = imports?.entries.filter((item) => sources.has(item.sourceId)) ?? [];
  const ids = new Set(entries.map((item) => item.payloadId));
  const payloads = imports?.payloads.filter((item) => ids.has(item.id)) ?? [];
  const storage = payloads.flatMap((payload) =>
    payload.kind === "imageSequence"
      ? (payload.frames ?? []).map((frame) => frame.storage)
      : [payload.storage],
  );
  if (storage.length + sources.size > 100000)
    throw new Error("Bundle media file count exceeds budget");
  const admit = async (file: string) => {
    if (!paths.has(file)) paths.set(file, await bundleAsset(base, file));
  };
  for (const source of document.sources) {
    if (source.runtimeUrl || source.dataUrl || "resolvedPath" in source)
      throw new Error(`Source ${source.id} has an unauthorized locator`);
    if (source.relativePath) await admit(source.relativePath);
  }
  for (const item of storage) {
    if (item?.kind !== "relative" || item.resolvedPath)
      throw new Error("Only bundle-relative media are authorized");
    await admit(item.relativePath);
  }
  const assets = new NativeQueueAssetStore(directory, [...paths.values()]);
  const freeze = (relativePath: string, identity: string) => {
    const file = paths.get(relativePath);
    if (!file) throw new Error("Unadmitted bundle asset");
    return assets.locator(
      { kind: "bundle", url: `aster-asset://local/${encodeURIComponent(file)}`, relativePath },
      extname(file).toLowerCase() || ".bin",
      identity,
    );
  };
  for (const source of document.sources)
    if (source.relativePath)
      source.relativePath = (
        await freeze(source.relativePath, source.contentIdentity)
      ).relativePath;
  for (const item of storage)
    Object.assign(item, await freeze(item.relativePath, item.byteIdentity));
  if (imports) document.mediaImports = { version: 1, entries, payloads };
}

export async function bundleAsset(base: string, file: string) {
  if (
    typeof file !== "string" ||
    !file.startsWith("assets/") ||
    file.length > 4096 ||
    /[\\:\0]/.test(file) ||
    file.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error("Expected a project-relative asset path");
  const path = join(base, file);
  if ((await realpath(path)) !== path || !(await lstat(path)).isFile())
    throw new Error(`Unsafe bundle asset: ${file}`);
  return path;
}

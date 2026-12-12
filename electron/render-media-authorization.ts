import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, rename, rm, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { MediaBytesIdentity } from "../src/importers/media-import-identity.js";
import { admittedPath, renderPathKey } from "./render-queue-paths.js";

interface AuthorizationOptions {
  allowedAssets: Map<string, string>;
  snapshotDirectory: string;
}

interface LocatedRenderMedia {
  locator: Record<string, unknown>;
  contentIdentity?: string;
  expectedFile?: { size: number; lastModified: number };
  rewriteContentIdentity?: (identity: string) => void;
}

interface AuthorizedRenderMediaPath {
  key: string;
  path: string;
  wasAuthorized: boolean;
}

/** Replace authorized links with content-addressed files in the job-owned directory. */
export async function prepareRenderMediaSnapshotForEnqueue(
  snapshot: string,
  { allowedAssets, snapshotDirectory }: AuthorizationOptions,
): Promise<string> {
  const manifest = parseManifest(snapshot);
  const capturedByIdentity = new Map<string, { path: string; identity: string }>();
  for (const located of collectLocators(manifest)) {
    const locator = located.locator;
    if (locator.kind === "inline") continue;
    const requestedPath = localAssetPath(locator.url);
    if (!requestedPath)
      throw new Error(
        "Render media locator must be inline or use the authorized local asset scheme",
      );
    const allowedPath = allowedAssets.get(renderPathKey(requestedPath));
    if (!allowedPath)
      throw new Error(`Render media asset is not authorized for this session: ${requestedPath}`);
    if (locator.kind !== "session" && locator.kind !== "bundle")
      throw new Error("Render media locator kind is invalid");
    if (locator.kind === "bundle") {
      if (typeof locator.relativePath !== "string")
        throw new Error("Render media bundle-relative path is invalid");
      validateBundlePath(allowedPath, locator.relativePath);
    }
    await verifyLocatedMetadata(allowedPath, located.expectedFile);
    const declaredIdentity = located.contentIdentity?.toLowerCase();
    const extension = safeExtension(allowedPath);
    const captureKey = isSha256Identity(declaredIdentity)
      ? declaredIdentity + extension
      : undefined;
    if (!captureKey && !located.rewriteContentIdentity)
      throw new Error(
        `Render media asset has no cryptographically recoverable identity: ${allowedPath}`,
      );
    let captured = captureKey ? capturedByIdentity.get(captureKey) : undefined;
    if (!captured) {
      captured = await captureVerifiedFile(
        allowedPath,
        snapshotDirectory,
        declaredIdentity,
        extension,
      );
      capturedByIdentity.set(captured.identity + extension, captured);
    }
    located.rewriteContentIdentity?.(captured.identity);
    locator.kind = "bundle";
    locator.root = resolve(snapshotDirectory);
    locator.relativePath = relative(snapshotDirectory, captured.path).replaceAll("\\", "/");
    locator.url = localAssetUrl(captured.path);
  }
  return JSON.stringify(manifest);
}

/** Reauthorizes verified bundle-relative assets and rejects expired external session grants. */
export async function authorizeRenderMediaSnapshotForLaunch(
  snapshot: string,
  { allowedAssets, snapshotDirectory }: AuthorizationOptions,
): Promise<AuthorizedRenderMediaPath[]> {
  const manifest = parseManifest(snapshot);
  const identityCache = new Map<string, string>();
  const verifiedPaths = new Map<string, string>();
  for (const located of collectLocators(manifest)) {
    const locator = located.locator;
    if (locator.kind === "inline") continue;
    if (locator.kind === "session")
      throw new Error("Render media queued job contains an unowned session locator");
    if (
      locator.kind !== "bundle" ||
      typeof locator.root !== "string" ||
      typeof locator.relativePath !== "string"
    )
      throw new Error("Render media bundle authorization is incomplete");
    if (renderPathKey(locator.root) !== renderPathKey(snapshotDirectory))
      throw new Error("Render media bundle root does not belong to this queued job");
    const target = containedBundleAsset(locator.root, locator.relativePath);
    await verifyLocatedFile(target, located.contentIdentity, identityCache);
    verifiedPaths.set(renderPathKey(target), admittedPath(target));
  }
  // Commit grants only after every locator verifies. A later invalid entry must not leave the first
  // asset reachable through the application protocol.
  return [...verifiedPaths].map(([key, path]) => {
    const wasAuthorized = allowedAssets.has(key);
    allowedAssets.set(key, path);
    return { key, path, wasAuthorized };
  });
}

function collectLocators(manifest: Record<string, unknown>): LocatedRenderMedia[] {
  if (manifest.version !== 1 || !Array.isArray(manifest.entries))
    throw new Error("Render media manifest version or entries are invalid");
  const result: LocatedRenderMedia[] = [];
  for (const entry of manifest.entries) {
    if (!isRecord(entry)) throw new Error("Render media manifest entry is invalid");
    if (entry.kind === "locator") {
      if (!isRecord(entry.locator)) throw new Error("Render media source locator is invalid");
      result.push({
        locator: entry.locator,
        ...(typeof entry.contentIdentity === "string"
          ? { contentIdentity: entry.contentIdentity }
          : {}),
      });
      continue;
    }
    if (entry.kind !== "imageSequence") continue;
    if (!isRecord(entry.selection) || !Array.isArray(entry.selection.frames))
      throw new Error("Render media image sequence is invalid");
    for (const frame of entry.selection.frames) {
      if (!isRecord(frame) || !isRecord(frame.file) || !isRecord(frame.file.locator))
        throw new Error("Render media image sequence frame is invalid");
      const file = frame.file;
      result.push({
        locator: frame.file.locator,
        ...(typeof file.byteIdentity === "string" ? { contentIdentity: file.byteIdentity } : {}),
        ...(typeof file.size === "number" && typeof file.lastModified === "number"
          ? { expectedFile: { size: file.size, lastModified: file.lastModified } }
          : {}),
        rewriteContentIdentity: (identity) => {
          file.byteIdentity = identity;
        },
      });
    }
  }
  return result;
}

async function captureVerifiedFile(
  sourcePath: string,
  snapshotDirectory: string,
  declaredIdentity: string | undefined,
  extension: string,
): Promise<{ path: string; identity: string }> {
  const temporary = join(snapshotDirectory, `.${randomUUID()}.tmp`);
  const hash = createHash("sha256");
  const fnv = declaredIdentity?.startsWith("fnv64:") ? new MediaBytesIdentity() : undefined;
  try {
    const reader = createReadStream(sourcePath);
    reader.on("data", (chunk: Buffer) => {
      hash.update(chunk);
      fnv?.update(chunk);
    });
    await pipeline(reader, createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
    const capturedIdentity = `sha256:${hash.digest("hex")}`;
    if (
      declaredIdentity &&
      declaredIdentity !== capturedIdentity &&
      declaredIdentity !== fnv?.digest()
    )
      throw new Error(`Render media content identity mismatch: ${sourcePath}`);
    const destination = containedBundleAsset(
      snapshotDirectory,
      `${capturedIdentity.slice("sha256:".length)}${extension}`,
    );
    const existing = await stat(destination).catch(() => undefined);
    if (existing) {
      if (!existing.isFile() || (await sha256File(destination)) !== capturedIdentity)
        throw new Error(`Render media content-addressed snapshot is invalid: ${destination}`);
      await rm(temporary, { force: true });
    } else await rename(temporary, destination);
    // The directory is owned by the job and never exposed for editing. Read-only mode also guards
    // against accidental application writes while a long video render is consuming the snapshot.
    await chmod(destination, 0o444).catch(() => undefined);
    return { path: destination, identity: capturedIdentity };
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function isSha256Identity(value: string | undefined): value is string {
  return Boolean(value && /^sha256:[a-f0-9]{64}$/i.test(value));
}

function safeExtension(path: string): string {
  const extension = extname(path).toLowerCase();
  return /^\.[a-z0-9]{1,12}$/.test(extension) ? extension : ".bin";
}

function parseManifest(snapshot: string): Record<string, unknown> {
  if (!snapshot || snapshot.length > 96 * 1024 * 1024)
    throw new Error("Render media manifest size is invalid");
  let parsed: unknown;
  try {
    parsed = JSON.parse(snapshot);
  } catch {
    throw new Error("Render media manifest must be valid JSON");
  }
  if (!isRecord(parsed)) throw new Error("Render media manifest is invalid");
  return parsed;
}

function localAssetPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 16_384) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "aster-asset:" || url.hostname !== "local") return undefined;
    const encoded = url.pathname.startsWith("/") ? url.pathname.slice(1) : url.pathname;
    const decoded = decodeURIComponent(encoded);
    return isAbsolute(decoded) ? resolve(decoded) : undefined;
  } catch {
    return undefined;
  }
}

function localAssetUrl(path: string): string {
  return `aster-asset://local/${encodeURIComponent(resolve(path))}`;
}

function validateBundlePath(assetPath: string, relativePath: string): void {
  if (!relativePath || relativePath.length > 4_096 || isAbsolute(relativePath))
    throw new Error("Render media bundle-relative path is invalid");
  const normalizedParts = relativePath.split(/[\\/]+/).filter(Boolean);
  if (normalizedParts.length < 1 || normalizedParts.some((part) => part === "." || part === ".."))
    throw new Error("Render media bundle-relative path escapes its bundle");
  let root = resolve(assetPath);
  for (let index = 0; index < normalizedParts.length; index += 1) root = dirname(root);
  const contained = containedBundleAsset(root, relativePath);
  if (renderPathKey(contained) !== renderPathKey(assetPath))
    throw new Error("Render media bundle-relative path does not match the authorized asset");
}

function containedBundleAsset(rootValue: string, relativePath: string): string {
  if (!isAbsolute(rootValue) || !relativePath || isAbsolute(relativePath))
    throw new Error("Render media bundle locator is invalid");
  const root = resolve(rootValue);
  const target = resolve(root, relativePath);
  const relation = relative(root, target);
  if (!relation || relation.startsWith("..") || isAbsolute(relation))
    throw new Error("Render media bundle-relative path escapes its trusted root");
  return target;
}

async function verifyLocatedFile(
  path: string,
  contentIdentity: string | undefined,
  identityCache: Map<string, string>,
): Promise<void> {
  await verifyLocatedMetadata(path);
  if (!contentIdentity) return;
  if (!isSha256Identity(contentIdentity))
    throw new Error(`Render media bundle identity is not cryptographically recoverable: ${path}`);
  let digest = identityCache.get(path);
  if (!digest) {
    digest = await sha256File(path);
    identityCache.set(path, digest);
  }
  if (digest !== contentIdentity.toLowerCase())
    throw new Error(`Render media content identity mismatch: ${path}`);
}

async function verifyLocatedMetadata(
  path: string,
  expectedFile?: LocatedRenderMedia["expectedFile"],
): Promise<void> {
  let metadata: Awaited<ReturnType<typeof stat>>;
  try {
    metadata = await stat(path);
  } catch {
    throw new Error(`Render media asset is missing: ${path}`);
  }
  if (!metadata.isFile()) throw new Error(`Render media asset is not a file: ${path}`);
  if (expectedFile) {
    if (metadata.size !== expectedFile.size)
      throw new Error(`Render media frame identity mismatch: ${path}`);
    // File pickers expose integer epoch milliseconds. Allow sub-millisecond filesystem rounding.
    if (Math.abs(metadata.mtimeMs - expectedFile.lastModified) >= 1)
      throw new Error(`Render media frame identity mismatch: ${path}`);
  }
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return `sha256:${hash.digest("hex")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

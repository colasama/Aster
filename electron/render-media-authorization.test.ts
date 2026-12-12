import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RenderMediaSnapshotStore } from "./render-media-snapshot-store";
import { renderPathKey } from "./render-queue-paths";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("render media local authorization", () => {
  it("rejects external session locators even if a picker grant still exists", async () => {
    const { store, path, identity } = await bundleAsset("external.wav", new Uint8Array([7, 8]));
    await expect(
      store.authorizeLaunch("job", manifest({ kind: "session", url: localUrl(path) }, identity), {
        allowedAssets: new Map([[renderPathKey(path), path]]),
      }),
    ).rejects.toThrow("unowned session locator");
  });

  it("rejects bundle traversal and ungranted renderer paths", async () => {
    const { store, path, identity } = await bundleAsset("safe.png", new Uint8Array([1]));
    await expect(
      store.capture(
        "job",
        manifest({ kind: "bundle", url: localUrl(path), relativePath: "../safe.png" }, identity),
        { allowedAssets: new Map([[renderPathKey(path), path]]) },
      ),
    ).rejects.toThrow("escapes");
    await expect(
      store.capture("job", manifest({ kind: "session", url: localUrl(path) }, identity), {
        allowedAssets: new Map(),
      }),
    ).rejects.toThrow("not authorized");
  });

  it("does not publish a partial asset grant when a later locator fails", async () => {
    const { store, path, identity } = await bundleAsset("first.png", new Uint8Array([3, 1, 4]));
    const prepared = JSON.parse(
      await store.capture(
        "job",
        manifest(
          { kind: "bundle", url: localUrl(path), relativePath: "assets/first.png" },
          identity,
        ),
        { allowedAssets: new Map([[renderPathKey(path), path]]) },
      ),
    );
    store.commit("job");
    expect(prepared.entries[0].locator.root).toBe(store.directoryFor("job"));
    prepared.entries.push({
      ...prepared.entries[0],
      sourceId: "missing",
      locator: {
        ...prepared.entries[0].locator,
        relativePath: "assets/missing.png",
      },
    });
    const launched = new Map<string, string>();

    await expect(
      store.authorizeLaunch("job", JSON.stringify(prepared), {
        allowedAssets: launched,
      }),
    ).rejects.toThrow("missing");
    expect(launched.size).toBe(0);
  });
});

async function bundleAsset(name: string, bytes: Uint8Array) {
  const root = await mkdtemp(join(tmpdir(), "aster-render-media-"));
  temporaryDirectories.push(root);
  const assets = join(root, "assets");
  const path = join(assets, name);
  await mkdir(assets);
  await writeFile(path, bytes);
  return {
    store: new RenderMediaSnapshotStore(join(root, "snapshots")),
    path,
    identity: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
  };
}

function localUrl(path: string): string {
  return `aster-asset://local/${encodeURIComponent(path)}`;
}

function manifest(locator: Record<string, unknown>, contentIdentity: string): string {
  return JSON.stringify({
    version: 1,
    entries: [
      {
        kind: "locator",
        sourceId: "source",
        sourceKind: "still",
        contentIdentity,
        locator,
      },
    ],
    payloads: [],
  });
}

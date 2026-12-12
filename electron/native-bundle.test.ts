import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { bundleAsset } from "./native-bundle";

test("a Studio project can reference only ordinary files beneath its asset directory", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "aster-bundle-")));
  try {
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "project.json"), "{}");
    const file = join(root, "assets", "scene.png");
    await writeFile(file, "image");
    expect(await bundleAsset(root, "assets/scene.png")).toBe(file);
    for (const path of ["project.json", "assets/../project.json", "assets/..\\project.json", file])
      await expect(bundleAsset(root, path)).rejects.toThrow();
    await symlink(root, join(root, "assets", "escape"), "junction");
    await expect(bundleAsset(root, "assets/escape/project.json")).rejects.toThrow(
      "Unsafe bundle asset",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

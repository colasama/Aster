import { mkdir, mkdtemp, readFile, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Project } from "../src/core/types";
import { SourceService } from "./service";
import { writeFiles } from "./source-files";

let root: string;
let service: SourceService;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "aster-src-"));
  service = new SourceService();
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const entry = () => join(root, "project.ts");
const snapshot = () => join(root, ".aster/project.json");
const read = async (): Promise<Project> => JSON.parse(await readFile(snapshot(), "utf8"));
const move = (revision: string, value: number) =>
  service.request({
    type: "sync",
    root,
    revision,
    batches: [
      {
        compositionId: "main",
        operations: [
          {
            type: "setProperty",
            layerId: "title",
            path: "position.0",
            value,
          },
        ],
      },
    ],
  });

it("rebases a queued undo on the pre-merge GUI state and retains unrelated external edits", async () => {
  const start = await service.request({ type: "init", root });
  const original = await read();
  const text = await readFile(entry(), "utf8");
  await writeFile(entry(), text.replace('text: "Aster"', 'text: "Outside"'));
  const merged = await move(start.revision, 123);
  expect(merged.merged).toBe(true);
  const undo = await service.request({
    type: "restore",
    root,
    revision: merged.revision,
    unmerged: true,
    compositions: original.compositions,
  });
  expect(undo.merged).toBe(true);
  const reopened = await new SourceService().request({ type: "build", root });
  expect(reopened.revision).toBe(undo.revision);
  const layer = (await read()).compositions[0].layers[0];
  expect(layer.text).toBe("Outside");
  expect(layer.transform.position[0]).toMatchObject({ value: 960 });
});

it("keeps the last good snapshot on conflict or invalid source and rejects stale manual saves", async () => {
  const start = await service.request({ type: "init", root });
  const text = await readFile(entry(), "utf8");
  const external = text.replace("[960,", "[780,");
  await writeFile(entry(), external);
  await expect(move(start.revision, 400)).rejects.toThrow(/conflict/i);
  await expect(
    service.request({ type: "edit", root, revision: start.revision, file: "project.ts", text }),
  ).rejects.toThrow(/changed/);
  expect(await readFile(entry(), "utf8")).toBe(external);
  await writeFile(entry(), "export default ;");
  await expect(service.request({ type: "build", root })).rejects.toThrow(/project.ts/);
  expect((await read()).compositions[0].layers[0].transform.position[0]).toMatchObject({
    value: 960,
  });
});

it("never lets a cache rebuild hide a newer native recovery file", async () => {
  await service.request({ type: "init", root });
  const recovery = join(root, ".aster/project.autosave.json");
  await writeFile(recovery, await readFile(snapshot()));
  await utimes(snapshot(), 100, 100);
  await utimes(recovery, 200, 200);
  await writeFile(entry(), (await readFile(entry(), "utf8")).replace("Untitled", "New name"));
  await service.request({ type: "build", root });
  expect((await stat(snapshot())).mtimeMs).toBeLessThan((await stat(recovery)).mtimeMs);
  expect((await read()).name).toBe("New name");
});

it("rolls back a failed multi-file save and refuses to publish through linked directories", async () => {
  await writeFile(entry(), "before");
  await writeFile(join(root, "scene.ts"), "outside");
  await expect(
    writeFiles(
      root,
      { "project.ts": "before", "scene.ts": "before" },
      { "project.ts": "next", "scene.ts": "next" },
    ),
  ).rejects.toThrow(/changed/);
  expect(await readFile(entry(), "utf8")).toBe("before");
  expect(await readFile(join(root, "scene.ts"), "utf8")).toBe("outside");
  const other = join(root, "assets");
  await mkdir(other);
  await symlink(other, join(root, ".aster"), "junction");
  const valid = join(root, "valid");
  await service.request({ type: "init", root: valid });
  await writeFile(entry(), await readFile(join(valid, "project.ts")));
  await expect(service.request({ type: "build", root })).rejects.toThrow(/directory/);
  await expect(stat(join(other, "project.json"))).rejects.toMatchObject({ code: "ENOENT" });
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// pnpm build && node scripts/author-smoke.mjs
const cli = resolve(import.meta.dirname, "../dist-electron/electron/author-cli.js");
const work = await mkdtemp(join(tmpdir(), "aster-author-"));
function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args, "--json"], {
    cwd: work,
    encoding: "utf8",
    timeout: 120_000,
  });
  if (result.error) throw result.error;
  assert(result.stdout, result.stderr);
  const response = JSON.parse(result.stdout);
  assert.equal(result.status, response.ok ? 0 : 1, result.stderr);
  return response;
}

try {
  const root = join(work, "motion");
  const entry = join(root, "project.ts");
  const snapshot = join(root, ".aster/project.json");
  assert(run("init", root).ok);
  await writeFile(
    entry,
    `
    import {project, scene, shape, tween} from "@aster/core";
    const dot = shape("dot", {size: [40, 40], position: [tween(30, 290, 0, 0.4), 90]});
    const main = scene("main", {width: 320, height: 180, fps: 30, duration: 0.5, layers: [dot]});
    export default project("motion", {compositions: [main]});
  `,
  );
  const built = run("build", root);
  assert(built.ok, built.error);
  assert.equal(built.revision, run("check", root).revision);
  const selected = run("inspect", root, "--layer", "dot");
  assert.equal(selected.items.length, 1);
  assert.equal(selected.items[0].file, "project.ts");
  assert.equal(selected.items[0].line, 3);
  const saved = await readFile(snapshot, "utf8");
  const png = join(work, "sheet.png");
  const preview = run("preview", root, "--at", "0,0.4", "--out", png);
  assert(preview.ok, preview.error);
  assert(preview.samples[1].differenceFromPrevious > 0);
  const before = await readFile(png);
  assert(!run("render", root, "--out", png).ok);
  assert.deepEqual(await readFile(png), before);
  const movie = run("export", root, "--out", "motion.mp4");
  assert(movie.ok, movie.error);
  assert.equal(movie.frames, 15);
  assert.equal((await readFile(join(work, "motion.mp4"))).toString("ascii", 4, 8), "ftyp");
  assert(run("save", root, "--out", "native").ok);
  assert(run("from-project", "native", "copy").ok);
  assert.equal(run("build", "copy").layers, 1);
  await writeFile(entry, 'import "node:fs";');
  assert(!run("build", root).ok);
  assert.equal(await readFile(snapshot, "utf8"), saved);
  console.log(
    "Verified source build, GPU previews, MP4 export, conversion and output preservation.",
  );
} finally {
  await rm(work, { recursive: true, force: true });
}

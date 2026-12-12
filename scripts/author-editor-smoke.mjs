import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Run after pnpm build. The standalone MCP process watches source files and saves explicitly.
const root = resolve(import.meta.dirname, "..");
const work = await mkdtemp(join(tmpdir(), "aster-source-editor-"));
const path = join(work, "show");
const entry = join(path, "project.ts");
const snapshot = join(path, ".aster/project.json");
const transport = new StdioClientTransport({
  command: process.env.ASTER_MCP_LAUNCHER ?? process.execPath,
  args: process.env.ASTER_MCP_LAUNCHER
    ? ["--background"]
    : [join(root, "dist-electron/electron/automation-mcp.js"), "--background"],
  stderr: "pipe",
});
let editorLog = "";
transport.stderr?.on("data", (data) => {
  editorLog = (editorLog + data).slice(-8192);
});
const client = new Client({ name: "aster-source-smoke", version: "1" });
async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
  const text = result.content.find((item) => item.type === "text")?.text;
  if (result.isError) throw new Error(`${name}: ${text}`);
  return JSON.parse(text);
}
async function until(predicate) {
  for (let i = 0; i < 150; i++) {
    if (await predicate()) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${predicate}`);
}
try {
  await cp(join(root, "examples/source"), path, {
    recursive: true,
    filter: (file) => !file.endsWith(".aster"),
  });
  await client.connect(transport, { timeout: 60_000 });
  const first = await call("get_editor_context");
  const fresh = join(work, "fresh");
  await call("save_project", { path: fresh, baseRevision: first.projectRevision });
  assert((await readFile(join(fresh, "project.ts"), "utf8")).includes("@aster/core"));
  const added = await call("execute_aster_code", {
    baseRevision: first.projectRevision,
    commit: true,
    code: 'aster.compositions.active().layers.addText({text:"Added by editor"});',
  });
  assert(added.committed, JSON.stringify(added));
  await call("save_project", { baseRevision: added.projectRevision });
  const dir = join(fresh, "compositions");
  const scenes = await Promise.all(
    (await readdir(dir)).map((name) => readFile(join(dir, name), "utf8")),
  );
  assert(scenes.some((code) => code.includes("Added by editor")));
  const opened = await call("open_project", { path, baseRevision: added.projectRevision });
  assert.equal(opened.projectId, "blue-hour");
  const original = await readFile(entry, "utf8");
  const edit = await call("execute_aster_code", {
    baseRevision: opened.projectRevision,
    commit: true,
    commands: [
      { type: "setTextContent", layerId: "headline", text: "MORNING" },
      { type: "setProperty", layerId: "headline", path: "position.0", value: 780 },
    ],
  });
  assert.equal(edit.committed, true, JSON.stringify(edit));
  // External changes cannot flush or replace an unsaved MCP transaction.
  const external = original.replace("BLUE HOUR", "EXTERNAL");
  await writeFile(entry, external);
  await delay(700);
  assert.equal((await call("get_editor_context")).projectRevision, edit.projectRevision);
  await assert.rejects(
    call("save_project", { baseRevision: edit.projectRevision }),
    /source conflict/i,
  );
  assert.equal(await readFile(entry, "utf8"), external);
  await writeFile(entry, original);
  await call("save_project", { baseRevision: edit.projectRevision });
  const saved = await readFile(entry, "utf8");
  assert(saved.includes('text: "MORNING"'));
  assert(saved.includes("position: [780, tween("));
  const current = await call("get_editor_context");
  assert.equal(current.projectRevision, edit.projectRevision);
  const bad = 'import "node:fs";';
  await writeFile(entry, bad);
  await delay(700);
  assert.equal((await call("get_editor_context")).projectRevision, edit.projectRevision);
  assert.equal(
    JSON.parse(await readFile(snapshot, "utf8")).compositions[0].layers[0].text,
    "MORNING",
  );
  await writeFile(entry, saved.replace('name: "Blue Hour"', 'name: "Early light"'));
  await until(async () => (await call("get_editor_context")).projectName === "Early light");
  const live = await call("get_editor_context", { reset: true });
  assert.equal(live.projectRevision, edit.projectRevision + 1);
  const fork = join(work, "copy");
  await call("save_project", { baseRevision: live.projectRevision, path: fork });
  assert.equal(await readFile(join(fork, "project.ts"), "utf8"), await readFile(entry, "utf8"));
  assert.equal(
    await readFile(join(fork, "dial.ts"), "utf8"),
    await readFile(join(path, "dial.ts"), "utf8"),
  );
  const asset = join(root, "build/icons/32x32.png");
  const imported = await call("import_assets", { path: asset, baseRevision: live.projectRevision });
  assert.equal(imported.imported, 1, JSON.stringify(imported));
  const save = await call("save_project", { baseRevision: imported.projectRevision });
  assert.equal(save.path, fork);
  const withMedia = JSON.parse(await readFile(join(fork, ".aster/project.json"), "utf8"));
  const storage = withMedia.mediaImports.payloads[0].storage;
  assert.equal(storage.kind, "relative");
  assert.deepEqual(await readFile(join(fork, storage.relativePath)), await readFile(asset));
  const savedPath = join(work, "with-media");
  await call("save_project", { path: savedPath, baseRevision: imported.projectRevision });
  await rm(join(savedPath, ".aster"), { force: true, recursive: true });
  await call("open_project", { path: savedPath, baseRevision: imported.projectRevision });
  assert.deepEqual(
    await readFile(join(savedPath, ".aster", storage.relativePath)),
    await readFile(asset),
  );
  console.log(
    "Verified explicit save, conflict recovery, source writeback, last-good recovery, external reload, media admission, Save As and reopening with no cache.",
  );
} catch (error) {
  console.error(editorLog);
  throw error;
} finally {
  await client.close();
  await rm(work, { recursive: true, force: true });
}

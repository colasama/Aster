// Build examples/iris, the release renderer and the desktop surface bridge first.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { defaultCli, mediaArgs, root } from "../golden-cases.mjs";

// Compile the working tree beside the desktop native addon. Both the session
// and the diff must share the same in-memory project change index.
async function loadModules() {
  const dir = await mkdtemp(join(root, "dist-electron/scene-edits-"));
  try {
    const entry = join(dir, "bench.ts");
    await writeFile(
      entry,
      `
      export { ProjectSession } from "../../src/core/session/project-session";
      export { sceneUpdate } from "../../src/renderer/native-project/scene-update";
      export { NativePreviewClient } from "../../electron/native-preview-client";
      export { preparePreviewSnapshot, parsePreviewSnapshot } from "../../electron/native-preview-snapshot";
    `,
    );
    await build({
      configFile: false,
      logLevel: "error",
      build: {
        ssr: entry,
        outDir: dir,
        emptyOutDir: false,
        rolldownOptions: { output: { entryFileNames: "bench.mjs" } },
      },
    });
    return await import(pathToFileURL(join(dir, "bench.mjs")).href);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const {
  ProjectSession,
  sceneUpdate,
  NativePreviewClient,
  parsePreviewSnapshot,
  preparePreviewSnapshot,
} = await loadModules();
const iris = JSON.parse(await readFile(join(root, "examples/iris/.aster/project.json"), "utf8"));
assert.equal(iris.sources.length, 0);
assert.equal(iris.compositions[0].layers.length, 8);
const hash = (data) => createHash("sha256").update(data).digest("hex");
const report = {
  cpu: cpus()[0].model,
  platform: process.platform,
  runtime: process.version,
  cli: hash(await readFile(defaultCli)),
  iris: hash(JSON.stringify(iris.compositions)),
  warmups: 5,
  samples: 120,
  results: [],
};

function projectWithLayers(count) {
  const project = structuredClone(iris);
  const layers = project.compositions[0].layers;
  const template = structuredClone(layers.find((l) => l.id === "hairline"));
  template.visible = false;
  template.transform.scale[0] = { mode: "static", value: 100 };
  while (layers.length < count)
    layers.push({ ...structuredClone(template), id: `off-${layers.length}` });
  return project;
}

async function admit(directory, { project, projectRevision }) {
  const snapshot = parsePreviewSnapshot({
    snapshotScope: "scene-edits",
    projectRevision,
    compositionId: project.activeCompositionId,
    projectDocument: JSON.stringify({ ...project, commandLog: [] }),
    width: 1920,
    height: 1080,
    time: 0,
    antiAliasing: "off",
    memoryBudgetMb: 512,
    visualization: "beauty",
    runtimeAssets: [],
  });
  return preparePreviewSnapshot({
    directory,
    index: projectRevision,
    snapshot,
    save: (dir, doc) => writeFile(join(dir, "project.json"), JSON.stringify(doc)),
  });
}

function open({ project, request }) {
  return new NativePreviewClient({
    executable: defaultCli,
    args: [
      "preview-project",
      "--project",
      project,
      "--request",
      request,
      ...mediaArgs,
      "--gpu-budget-bytes",
      String(512 * 1048576),
    ],
  });
}

async function observe(client, revision) {
  const { generation } = client.current;
  const result = await client.query({ generation, time: 0, ids: ["wordmark"], pickBoxes: true });
  assert.equal(result.revision, revision);
  assert.equal(result.geometry[0].id, "wordmark");
  assert.ok(result.pickBoxes.some((box) => box.id === "wordmark"));
  return {
    geometry: result.geometry,
    visible: result.visibleLayerIds,
    pickBoxes: result.pickBoxes,
    rgba: hash(await client.capture(generation, 0, "rgba")),
  };
}

function percentiles(rows) {
  return Object.fromEntries(
    Object.keys(rows[0]).map((key) => {
      const sorted = rows.map((row) => row[key]).sort((a, b) => a - b);
      const at = (p) => +sorted[Math.ceil(sorted.length * p) - 1].toFixed(3);
      return [key, { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) }];
    }),
  );
}

async function measure(layerCount) {
  const directory = await mkdtemp(join(tmpdir(), "aster-scene-edits-"));
  const session = new ProjectSession(projectWithLayers(layerCount));
  const rows = [];
  const references = {};
  let client;
  let fullRebuilds = 0;
  try {
    client = open(await admit(directory, session.state));
    const adapter = (await client.ready).adapter.name;
    for (let i = 0; i < report.warmups + report.samples; i++) {
      const text = i % 2 ? "ASTER" : "ASTRA";
      const { project, projectRevision } = session.state;
      const start = performance.now();
      const { revision } = session.commit({
        requestId: String(i),
        baseRevision: projectRevision,
        operations: [{ type: "setTextContent", layerId: "wordmark", text }],
      });
      const update = sceneUpdate(project, session.state.project, client.current, revision);
      const sent = performance.now();
      if (!update || !(await client.applyChanges(update))) {
        fullRebuilds++;
        const next = await admit(directory, session.state);
        await client.replace(next.project, next.request);
      }
      const ack = performance.now();
      assert.equal(client.current.source.revision, revision);
      const frame = await client.present(0);
      const presented = performance.now();
      await client.release(frame.sequence);
      if (i >= report.warmups)
        rows.push({
          commandToDiffMs: sent - start,
          commandToAckMs: ack - start,
          presentMs: presented - ack,
          commandToFrameMs: presented - start,
          payloadBytes: update ? Buffer.byteLength(update.payload) : 0,
        });
      // Check both alternating values against independent full admissions after timing.
      if (i >= report.warmups + report.samples - 2) {
        assert.equal(session.state.project.compositions[0].layers[0].text, text);
        const oracleDir = join(directory, text);
        await mkdir(oracleDir);
        const oracle = open(await admit(oracleDir, session.state));
        try {
          await oracle.ready;
          const reference = await observe(oracle, revision);
          assert.deepEqual(await observe(client, revision), reference);
          references[text] = reference;
        } finally {
          await oracle.close();
        }
      }
    }
    assert.equal(fullRebuilds, 0);
    assert.notEqual(references.ASTER.rgba, references.ASTRA.rgba);
    const summary = percentiles(rows);
    const finalRevision = client.current.source.revision;
    report.results.push({
      layerCount,
      adapter,
      summary,
      fullRebuilds,
      finalRevision,
      references,
      rows,
    });
    console.log({ layerCount, summary, fullRebuilds, finalRevision });
  } finally {
    try {
      await client?.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

for (const count of [8, 1024, 2048]) await measure(count);
const output = join(root, "artifacts/refactor");
await mkdir(output, { recursive: true });
await writeFile(join(output, "scene-edits.json"), JSON.stringify(report, null, 2));

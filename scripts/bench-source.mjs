// pnpm electron:compile && node scripts/bench-source.mjs [--runs 5]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { SourceClient } from "../dist-electron/electron/source-client.js";

const { values } = parseArgs({ options: { runs: { type: "string", default: "5" } } });
const runs = Number(values.runs);
assert(Number.isSafeInteger(runs) && runs > 0 && runs <= 100, "--runs must be 1 to 100");
const examples = resolve(import.meta.dirname, "../examples");
const round = (value) => Number(value.toFixed(2));

// Include worker startup, message transfer and persistence in request latency.
// Sample the calling thread, including the gaps before the first tick and after
// the last. Timer jitter is included. These are not renderer frame times.
async function measure(client, request) {
  let longest = 0;
  let overFrame = 0;
  const start = performance.now();
  let previous = start;
  function sample() {
    const now = performance.now();
    const gap = now - previous;
    previous = now;
    longest = Math.max(longest, gap);
    if (gap > 1000 / 60) overFrame++;
  }
  const timer = setInterval(sample, 1);
  try {
    const result = await client.request(request);
    sample();
    return {
      result,
      metrics: {
        elapsedMs: round(previous - start),
        maxMainLoopGapMs: round(longest),
        gapsOver16_67ms: overFrame,
      },
    };
  } finally {
    clearInterval(timer);
  }
}

async function fresh(request) {
  const client = new SourceClient();
  try {
    return await measure(client, request);
  } finally {
    await client.close();
  }
}

async function snapshot({ bundle }) {
  return JSON.parse(await readFile(join(bundle, "project.json"), "utf8"));
}

async function sources({ root, files }) {
  const contents = new Map();
  for (const file of files) contents.set(file, await readFile(join(root, file), "utf8"));
  return contents;
}

async function benchmark(root, expectedCompositions) {
  const client = new SourceClient();
  const build = { type: "build", root };
  const warm = [];
  let result;
  let cold;
  let expected;
  let before;
  let change;
  try {
    ({ result, metrics: cold } = await measure(client, build));
    assert.equal(result.compositions, expectedCompositions);
    before = await sources(result);
    expected = await snapshot(result);
    const scene = expected.compositions.find((c) => c.id === expected.activeCompositionId);
    const layer = scene.layers.find((l) => !l.locked && l.transform.position[0].mode === "static");
    assert(layer, "Expected a directly editable X position");
    const x = layer.transform.position[0];
    const path = "position.0";
    change = {
      compositionId: scene.id,
      layerId: layer.id,
      path,
      from: x.value,
      to: x.value + runs,
    };
    for (let i = 0; i < runs; i++) {
      const operation = { type: "setProperty", layerId: layer.id, path, value: ++x.value };
      const request = {
        type: "sync",
        root,
        revision: result.revision,
        batches: [{ compositionId: scene.id, operations: [operation] }],
      };
      const edit = await measure(client, request);
      assert.notEqual(edit.result.revision, result.revision);
      assert.equal(edit.result.overrides, 0);
      result = edit.result;
      warm.push(edit.metrics);
    }
  } finally {
    await client.close();
  }

  // Verification and fixture I/O stay outside the timing windows. Reopen with
  // an empty cache so an in-memory mutation cannot stand in for source writeback.
  assert.deepEqual(await snapshot(result), expected);
  const after = await sources(result);
  const changed = [...after.keys()].filter((file) => before.get(file) !== after.get(file));
  assert.equal(changed.length, 1);
  assert(changed[0].endsWith(".ts"));
  const reopened = await fresh(build);
  assert.equal(reopened.result.revision, result.revision);
  assert.deepEqual(await snapshot(reopened.result), expected);

  const times = warm.map((sample) => sample.elapsedMs).sort((a, b) => a - b);
  return {
    name: result.name,
    compositions: result.compositions,
    layers: result.layers,
    files: result.files.length,
    sourceBytes: [...before.values()].reduce((n, text) => n + Buffer.byteLength(text), 0),
    coldBuild: cold,
    warmSync: {
      medianMs: round((times[Math.floor((runs - 1) / 2)] + times[Math.floor(runs / 2)]) / 2),
      maxMainLoopGapMs: Math.max(...warm.map((s) => s.maxMainLoopGapMs)),
      samples: warm,
    },
    change: { ...change, file: changed[0], overrides: result.overrides, verifiedAfterReopen: true },
  };
}

const work = await mkdtemp(join(tmpdir(), "aster-bench-source-"));
try {
  const small = join(work, "blue-hour");
  const large = join(work, "enchanted-love");
  const bundle = join(work, "native");
  const init = await fresh({ type: "init", root: small });
  for (const file of ["project.ts", "dial.ts"])
    await copyFile(join(examples, "source", file), join(small, file));
  const blueHour = await benchmark(small, 2);
  execFileSync(process.execPath, [join(examples, "projects/enchanted-love/build.mjs"), bundle]);
  const convert = await fresh({ type: "convert", root: large, bundle });
  const enchantedLove = await benchmark(large, 154);
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        cpu: cpus()[0]?.model,
        runs,
        heartbeatMs: 1,
        coldInit: init.metrics,
        coldConvert: convert.metrics,
        blueHour,
        enchantedLove,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(work, { recursive: true, force: true });
}

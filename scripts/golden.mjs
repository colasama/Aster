// Usage: pnpm test:golden [--only id,id] [--cli path] [--update]
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  defaultCli,
  frameRequest,
  frameSettings,
  goldenRoot,
  mediaArgs,
  root,
  selectCases,
} from "./golden-cases.mjs";
import { nativeReleaseBuild } from "./native-build.mjs";

const { values } = parseArgs({
  options: { update: { type: "boolean" }, only: { type: "string" }, cli: { type: "string" } },
});
const cases = selectCases(values.only);
const cli = values.cli ?? defaultCli;
if (!values.cli) {
  const { file, args } = nativeReleaseBuild("golden");
  execFileSync(file, args, { cwd: root, stdio: "inherit" });
}

const start = performance.now();
const work = mkdtempSync(join(tmpdir(), "aster-golden-"));
const failures = [];
let identical = 0;
let compared = 0;

function renderBatch() {
  const jobs = cases.map((entry) => {
    const request = join(work, `${entry.id}.request.json`);
    writeFileSync(
      request,
      JSON.stringify({
        settings: frameSettings(entry),
        frames: entry.frames.map((frame) => ({ frame: frameRequest(entry, frame) })),
        plugins: [],
      }),
    );
    return { project: entry.project, request, out: join(work, entry.id) };
  });
  const batch = join(work, "jobs.json");
  writeFileSync(batch, JSON.stringify(jobs));
  const result = spawnSync(
    cli,
    ["render-project", "--batch", batch, "--temporary-capture", ...mediaArgs],
    {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const failed = cases.find(({ id }) => !existsSync(join(work, id, "report.json")));
    throw new Error(
      `Render failed at ${failed?.id ?? "batch end"}: ${result.stderr || result.stdout.trim().split("\n").at(-1) || result.signal}`,
    );
  }
}

function compare(entry, frame, candidate, reference) {
  const label = `${entry.id}@${frame}`;
  if (!existsSync(reference)) {
    failures.push(`${label}: missing ${reference}`);
    return;
  }
  // Different PNG encodings can represent the same pixels. Keep the native comparator authoritative.
  if (readFileSync(candidate).equals(readFileSync(reference))) {
    identical++;
    return;
  }
  compared++;
  const result = spawnSync(
    cli,
    ["compare", "--reference", reference, "--candidate", candidate, "--tolerance", entry.tolerance],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status === 1)
    failures.push(`${label}: outside ${entry.tolerance} tolerance for ${reference}`);
  else if (result.status !== 0)
    failures.push(
      `${label}: comparison failed: ${result.stderr || result.stdout || result.signal}`,
    );
}

try {
  renderBatch();
  const outputs = cases.flatMap((entry) => {
    const directory = join(work, entry.id);
    const report = JSON.parse(readFileSync(join(directory, "report.json"), "utf8"));
    const backend = report.adapter.backend.toLowerCase();
    if (
      !/^[a-z0-9]+$/.test(backend) ||
      report.status !== "passed" ||
      report.frames.length !== entry.frames.length
    )
      throw new Error(`Invalid batch report for ${entry.id}`);
    return entry.frames.map((frame, index) => {
      const receipt = report.frames[index];
      const candidate = join(directory, String(index), "candidate.png");
      if (
        receipt.index !== index ||
        receipt.width !== entry.size.width ||
        receipt.height !== entry.size.height ||
        !existsSync(candidate)
      )
        throw new Error(`Missing or invalid capture for ${entry.id}@${frame}`);
      return {
        entry,
        frame,
        candidate,
        reference: join(goldenRoot, backend, entry.id, `${frame}.png`),
      };
    });
  });
  for (const { entry, frame, candidate, reference } of outputs) {
    if (values.update) {
      mkdirSync(dirname(reference), { recursive: true });
      copyFileSync(candidate, reference);
    } else compare(entry, frame, candidate, reference);
  }
  const detail = values.update
    ? "updated"
    : `${identical} identical, ${compared} compared, ${failures.length} failed`;
  console.log(
    `${cases.length} cases, ${outputs.length} frames (${detail}) in ${((performance.now() - start) / 1000).toFixed(2)}s`,
  );
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

// Renders tests/golden cases with the native CLI and compares them with committed reference PNGs.
// Usage: node scripts/golden.mjs [--update] [--only id,id] [--cli path]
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
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "..");
const { values } = parseArgs({
  options: { update: { type: "boolean" }, only: { type: "string" }, cli: { type: "string" } },
});
const exe = process.platform === "win32" ? ".exe" : "";
const cli = values.cli ?? join(root, "target/release", `aster-render-cli${exe}`);
if (!values.cli)
  execFileSync("cargo", ["build", "--release", "-p", "aster-render-cli"], {
    cwd: root,
    stdio: "inherit",
  });

const goldenRoot = join(root, "tests/golden");
const only = values.only?.split(",");
const cases = JSON.parse(readFileSync(join(goldenRoot, "cases.json"), "utf8")).filter(
  (entry) => !only || only.includes(entry.id),
);
const work = mkdtempSync(join(tmpdir(), "aster-golden-"));
const failures = [];

try {
  for (const entry of cases) {
    const project = join(goldenRoot, "projects", `${entry.id}.json`);
    const composition = JSON.parse(readFileSync(project, "utf8")).compositions.find(
      (item) => item.id === entry.composition,
    );
    const rate = composition.frameRate.numerator / composition.frameRate.denominator;
    const scale = { ssaa2x: 2, ssaa4x: 4 }[entry.aa] ?? 1;
    const renderTarget = { width: entry.size.width * scale, height: entry.size.height * scale };
    const request = join(work, `${entry.id}.request.json`);
    writeFileSync(
      request,
      JSON.stringify({
        settings: {
          resources: {
            visualization: "beauty",
            locale: "en-US",
            layouts: {},
            surface: {
              revision: 1,
              maxTextureDimension: 4096,
              memoryBudgetMb: 512,
              renderScale: scale,
            },
            maximumRasterDimension: 8192,
            maximumRasterPixels: 67108864,
          },
          selectedLayerId: null,
          shadowMapSize: 1024,
        },
        frames: entry.frames.map((frame) => ({
          frame: {
            snapshotScope: "golden",
            projectRevision: 1,
            compositionId: entry.composition,
            time: frame / rate,
            target: entry.size,
            renderTarget,
            antiAliasing: entry.aa,
            shadowsEnabled: true,
          },
        })),
        plugins: [],
      }),
    );
    const out = join(work, entry.id);
    const render = spawnSync(
      cli,
      [
        "render-project",
        ...["--project", project, "--request", request, "--out", out],
        ...["--ffmpeg", join(root, "build/ffmpeg", `ffmpeg${exe}`)],
        ...["--ffprobe", join(root, "build/ffmpeg", `ffprobe${exe}`)],
      ],
      { encoding: "utf8" },
    );
    if (render.status !== 0) {
      failures.push(`${entry.id}: render failed\n${(render.stderr || render.stdout).trim()}`);
      continue;
    }
    const backend = JSON.parse(
      readFileSync(join(out, "report.json"), "utf8"),
    ).adapter.backend.toLowerCase();
    for (const [index, frame] of entry.frames.entries()) {
      const candidate = join(out, String(index), "candidate.png");
      const reference = join(goldenRoot, backend, entry.id, `${frame}.png`);
      if (values.update) {
        mkdirSync(join(goldenRoot, backend, entry.id), { recursive: true });
        copyFileSync(candidate, reference);
        continue;
      }
      if (!existsSync(reference)) {
        failures.push(`${entry.id}@${frame}: no ${backend} reference`);
        continue;
      }
      try {
        execFileSync(
          cli,
          [
            "compare",
            "--reference",
            reference,
            "--candidate",
            candidate,
            "--tolerance",
            entry.tolerance ?? "gpu",
          ],
          { stdio: "ignore" },
        );
      } catch {
        failures.push(`${entry.id}@${frame}: differs from ${reference}`);
      }
    }
    console.log(
      `${entry.id}: ${values.update ? "updated" : "checked"} ${entry.frames.length} frames`,
    );
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}

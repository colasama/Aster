import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { build } from "vite";
import { buildNative } from "./native-build.mjs";
import { binaryName } from "./prepare-ffmpeg.mjs";

const renderOnly = process.argv.includes("--render-only");
const desktop = process.argv.includes("--desktop");
const output = resolve(
  desktop
    ? "artifacts/studio"
    : (process.argv[renderOnly ? 3 : 2] ??
        `release/${renderOnly ? "render" : "studio"}-${process.platform}-${process.arch}`),
);
const entries = {
  "electron/author-cli": "electron/author-cli.ts",
  "electron/automation-mcp": "electron/automation-mcp.ts",
  "source/worker": "authoring/worker.ts",
  "headless/index": "src/headless/index.ts",
  "headless/edit-worker": "src/headless/edit-worker.ts",
};

async function bundle(outDir) {
  await build({
    configFile: false,
    publicDir: false,
    resolve: { tsconfigPaths: true },
    define: { __APP_VERSION__: JSON.stringify("studio") },
    ssr: { noExternal: true, external: ["typescript-compiler"] },
    build: {
      ssr: true,
      target: "node22",
      outDir,
      emptyOutDir: true,
      rolldownOptions: {
        input: entries,
        output: { entryFileNames: "[name].js", chunkFileNames: "shared/[name]-[hash].js" },
      },
    },
  });
  writeFileSync(
    join(outDir, "package.json"),
    JSON.stringify({ private: true, type: "module", engines: { node: ">=22.16" } }),
  );
  cpSync("node_modules/typescript-compiler", join(outDir, "node_modules/typescript-compiler"), {
    recursive: true,
    dereference: true,
    filter: (path) =>
      statSync(path).isDirectory() ||
      /[/\\](?:package\.json|LICENSE\.txt|typescript\.js|lib\.(?:es|decorators).*\.d\.ts)$/.test(
        path,
      ),
  });
}

if (desktop) {
  await bundle(output);
  const runtime = process.env.ASTER_STUDIO_NODE || process.execPath;
  const prefix = process.platform === "win32" ? dirname(runtime) : resolve(dirname(runtime), "..");
  cpSync(runtime, join(output, binaryName("node")));
  cpSync(join(prefix, "LICENSE"), join(output, "NODE_LICENSE"));
} else {
  if (existsSync(output)) throw new Error(`Choose a new Studio output directory: ${output}`);
  if (renderOnly && !process.env.ASTER_NATIVE_ARCH)
    execFileSync("cargo", ["build", "--locked", "--release", "-p", "aster-render-cli"], {
      stdio: "inherit",
    });
  else buildNative();
  if (!existsSync(join("build/ffmpeg", binaryName("ffmpeg"))))
    execFileSync(process.execPath, ["scripts/prepare-ffmpeg.mjs"], { stdio: "inherit" });
  mkdirSync(resolve(output, ".."), { recursive: true });
  const stage = mkdtempSync(`${output}.tmp-`);
  try {
    if (!renderOnly) await bundle(join(stage, "studio"));
    for (const name of ["LICENSE", "NOTICE", "Cargo.lock", "pnpm-lock.yaml"])
      cpSync(name, join(stage, name));
    cpSync("docs/THIRD_PARTY_LICENSES.md", join(stage, "THIRD_PARTY_LICENSES.md"));
    const bin = join(stage, "bin");
    // A linked media cache must never become the destination for the native launchers.
    cpSync("build/ffmpeg", bin, { recursive: true, dereference: true });
    for (const name of renderOnly
      ? ["aster-render-cli"]
      : ["aster-cli", "aster-mcp", "aster-render-cli", "aster-desktop-bridge"]) {
      const file = binaryName(name);
      cpSync(join("target/release", file), join(bin, file));
    }
    if (process.platform === "win32") {
      const dxc = process.env.ASTER_DXC_DIR || dirname(createRequire(import.meta.url)("electron"));
      for (const file of ["dxcompiler.dll", "dxil.dll"]) cpSync(join(dxc, file), join(bin, file));
    } else chmodSync(stage, 0o755);
    renameSync(stage, output);
    console.log(
      renderOnly
        ? `Render ready in ${output}`
        : `Studio ready in ${output} (requires Node 22.16+ on PATH)`,
    );
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

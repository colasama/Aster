import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function macosTarget(arch) {
  if (arch === "arm64") return "aarch64-apple-darwin";
  if (arch === "x64") return "x86_64-apple-darwin";
  throw new Error(`Unsupported macOS architecture: ${arch}`);
}

// Build both packages together so golden tests and packaged binaries use the same Cargo features.
export function buildNative() {
  const arch = process.platform === "darwin" && process.env.ASTER_NATIVE_ARCH;
  const target = arch && macosTarget(arch);
  const args = [
    "build",
    "--locked",
    "--release",
    "-p",
    "aster-desktop-bridge",
    "-p",
    "aster-render-cli",
  ];
  if (target) args.push("--target", target);
  execFileSync("cargo", args, { stdio: "inherit" });
  if (!target) return;
  mkdirSync("target/release", { recursive: true });
  for (const name of ["aster-desktop-bridge", "aster-mcp", "aster-cli", "aster-render-cli"]) {
    const file = join("target/release", name);
    copyFileSync(join(process.env.CARGO_TARGET_DIR ?? "target", target, "release", name), file);
    execFileSync("codesign", ["--force", "--sign", "-", file], { stdio: "inherit" });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  buildNative();

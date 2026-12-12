import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { binaryName, prepareFfmpegBundle } from "./prepare-ffmpeg.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(
  readFileSync(new URL("ffmpeg-downloads.json", import.meta.url), "utf8"),
);

// Verify cached downloads too: a cache hit must not bypass the pinned digest.
async function downloadAsset(url, sha256, cachePath) {
  const matches = (bytes) => createHash("sha256").update(bytes).digest("hex") === sha256;
  let bytes = existsSync(cachePath) ? readFileSync(cachePath) : undefined;
  if (!bytes || !matches(bytes)) {
    // curl is present on all three runners and honors the host's proxy settings.
    const { stdout } = await promisify(execFile)(
      "curl",
      [
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--retry",
        "3",
        "--connect-timeout",
        "30",
        "--max-time",
        "120",
        url,
      ],
      { encoding: "buffer", maxBuffer: 128 * 1024 * 1024, windowsHide: true },
    );
    bytes = stdout;
    if (!matches(bytes)) {
      throw new Error(`SHA-256 mismatch: ${url}`);
    }
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, bytes);
  }
  return url.endsWith(".gz") ? gunzipSync(bytes) : bytes;
}

async function main() {
  const { values } = parseArgs({ options: { target: { type: "string" } } });
  const host = `${process.platform}-${process.arch}`;
  const target = values.target ?? host;
  const archive = process.platform === "darwin" ? "zip" : "gz";
  if (!target.startsWith(`${process.platform}-`) || !manifest.assets[`ffmpeg-${target}.${archive}`])
    throw new Error(`Unsupported target on ${process.platform}: ${target}`);

  const cache = join(projectRoot, ".aster-cache", "ffmpeg");
  const directory = join(cache, target);
  mkdirSync(directory, { recursive: true });
  const assets = {};
  for (const tool of ["ffmpeg", "ffprobe"]) {
    const name = `${tool}-${target}.${archive}`;
    const asset = manifest.assets[name];
    const bytes = await downloadAsset(asset.url, asset.sha256, join(cache, name));
    const executable =
      archive === "zip"
        ? execFileSync("tar", ["-xOf", "-", tool], { input: bytes, maxBuffer: 256 * 1024 * 1024 })
        : bytes;
    if (executable.includes("--enable-nonfree")) {
      throw new Error("Refusing to bundle FFmpeg configured with --enable-nonfree");
    }
    const path = join(directory, binaryName(tool));
    writeFileSync(path, executable);
    if (process.platform !== "win32") chmodSync(path, 0o755);
    assets[name] = asset;
  }
  const staging = prepareFfmpegBundle(
    join(directory, binaryName("ffmpeg")),
    join(directory, binaryName("ffprobe")),
    target === host,
  );
  for (const extension of ["LICENSE", "README"]) {
    const name = `${target}.${extension}`;
    const asset = manifest.assets[name];
    writeFileSync(
      join(staging, name),
      await downloadAsset(asset.url, asset.sha256, join(cache, name)),
    );
    assets[name] = asset;
  }
  writeFileSync(
    join(staging, "ffmpeg-download.json"),
    `${JSON.stringify({ flavor: "gpl-preview", assets }, null, 2)}\n`,
  );
  process.stdout.write(`Prepared pinned FFmpeg and FFprobe for ${target}\n`);
}

await main();

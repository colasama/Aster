import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const staging = fileURLToPath(new URL("../build/ffmpeg", import.meta.url));

export function binaryName(tool) {
  return process.platform === "win32" ? `${tool}.exe` : tool;
}

function findTool(tool, preferredDirectory) {
  const variable = `ASTER_${tool.toUpperCase()}_PATH`;
  const configured = process.env[variable]?.trim();
  const candidates = configured
    ? [resolve(configured)]
    : [preferredDirectory, ...(process.env.PATH ?? "").split(delimiter)]
        .filter(Boolean)
        .map((entry) => join(entry.replace(/^"|"$/g, ""), binaryName(tool)));
  for (const candidate of candidates) {
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) return realpathSync(candidate);
  }
  throw new Error(
    `Cannot find ${tool} via ${configured ?? "PATH"}. Set ${variable} to its executable.`,
  );
}

function describeTool(source, runnable) {
  const build = runnable
    ? execFileSync(source, ["-hide_banner", "-version"], {
        encoding: "utf8",
        timeout: 15_000,
        windowsHide: true,
      }).trim()
    : "not executed (cross-architecture staging)";
  return { source, version: build.split(/\r?\n/, 1)[0], build };
}

export function prepareFfmpegBundle(ffmpeg, ffprobe, runnable = true) {
  const provenance = {
    ...describeTool(ffmpeg, runnable),
    ffprobe: describeTool(ffprobe, runnable),
  };
  rmSync(staging, { force: true, recursive: true });
  mkdirSync(staging, { recursive: true });
  for (const [name, source] of Object.entries({ ffmpeg, ffprobe })) {
    const destination = join(staging, binaryName(name));
    copyFileSync(source, destination);
    if (process.platform !== "win32") chmodSync(destination, 0o755);
  }
  writeFileSync(join(staging, "ffmpeg-source.json"), `${JSON.stringify(provenance, null, 2)}\n`);
  return staging;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const ffmpeg = findTool("ffmpeg");
  const ffprobe = findTool("ffprobe", dirname(ffmpeg));
  const directory = prepareFfmpegBundle(ffmpeg, ffprobe);
  process.stdout.write(`Prepared FFmpeg and FFprobe in ${directory}\n`);
}

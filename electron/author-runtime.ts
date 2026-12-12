import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NativePreviewSnapshot } from "../src/core/rendering/native-preview-protocol.js";
import type { ResolvePreviewPlugins } from "./native-preview-plugins.js";
import type { preparePreviewSnapshot } from "./native-preview-snapshot.js";
import type { NativeQueueExportRuntime } from "./native-queue-export.js";

export interface NativeResources {
  bundle?: string;
  projectRevision?: number;
  snapshotScope?: string;
  renderMediaSnapshot?: string;
  authorizedPaths?: readonly string[];
  runtime?: NativeQueueExportRuntime;
  resolvePlugins?: ResolvePreviewPlugins;
  save?: Parameters<typeof preparePreviewSnapshot>[0]["save"];
  runtimeAssets?: NativePreviewSnapshot["runtimeAssets"];
}

const root = resolve(import.meta.dirname, "../..");
const suffix = process.platform === "win32" ? ".exe" : "";
const installed = existsSync(join(root, "bin", `aster-render-cli${suffix}`));
const bin = installed ? join(root, "bin") : join(root, "target", "release");

export function authorRuntime(): NativeQueueExportRuntime {
  const media = installed ? bin : join(root, "build", "ffmpeg");
  const compilerDir = installed
    ? existsSync(join(bin, "dxcompiler.dll"))
      ? bin
      : resolve(root, "..")
    : join(root, "node_modules", "electron", "dist");
  return {
    renderer: join(bin, `aster-render-cli${suffix}`),
    ffmpeg: join(media, `ffmpeg${suffix}`),
    ffprobe: join(media, `ffprobe${suffix}`),
    compiler: process.platform === "win32" ? join(compilerDir, "dxcompiler.dll") : undefined,
  };
}

/** Single-use bridge calls never inherit the desktop profile or IPC connection. */
export async function invokeBridge(
  command: string,
  args: Record<string, unknown>,
  profile?: string,
): Promise<unknown> {
  const directory = profile ?? (await mkdtemp(join(tmpdir(), "aster-bridge-")));
  try {
    const input = JSON.stringify({ id: 1, command, args });
    if (Buffer.byteLength(input) > 268435456) throw new Error("Bridge request exceeded 256 MiB");
    const reply = await new Promise<string>((accept, reject) => {
      const child = execFile(
        join(bin, `aster-desktop-bridge${suffix}`),
        ["--app-data-dir", directory],
        { maxBuffer: 268435456, timeout: 120000, windowsHide: true },
        (error, stdout) => (error ? reject(error) : accept(stdout)),
      );
      child.stdin?.on("error", reject);
      child.stdin?.end(`${input}\n`);
    });
    const response = JSON.parse(reply);
    if (response.id !== 1 || response.error)
      throw new Error(response.error ?? "Invalid bridge response");
    return response.result;
  } finally {
    if (!profile) await rm(directory, { recursive: true, force: true });
  }
}

export const resolvePlugins: ResolvePreviewPlugins = (references) =>
  invokeBridge("prepare_native_preview_plugins", { references });

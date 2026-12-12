import { createHash } from "node:crypto";
import { lstat, mkdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, parse, resolve } from "node:path";
import type { RenderJobManifest, RenderOutputModule } from "../src/core/rendering/render-queue.js";
import { NativeOutputAdmission } from "./native-output-admission.js";
import type { NativeProjectExportReceipt } from "./native-project-export-protocol.js";

interface OutputTarget {
  output: RenderOutputModule;
  destination: string;
  stagingPath: string;
  backupPath: string;
  nativeAdmission?: NativeOutputAdmission;
}

/** Stages every module beside its destination and publishes only after all modules are complete. */
export class AtomicRenderOutputPublisher {
  readonly #manifest: RenderJobManifest;
  readonly #targets: Map<string, OutputTarget>;
  #prepared = false;
  #published = false;
  #admission?: Promise<void>;
  readonly #recoveryBackups = new Set<string>();
  readonly #ownedBackups = new Set<string>();

  constructor(manifest: RenderJobManifest, leaseId: string) {
    this.#manifest = structuredClone(manifest);
    const destinations = new Set<string>();
    this.#targets = new Map(
      this.#manifest.outputs.map((output) => {
        validateOutput(output, manifest);
        const destination = resolveOutputDestination(output.destination);
        const destinationKey =
          process.platform === "win32" ? destination.toLocaleLowerCase() : destination;
        if (destinations.has(destinationKey))
          throw new Error("Render outputs cannot publish to the same destination");
        destinations.add(destinationKey);
        const token = createHash("sha256")
          .update(`${manifest.id}:${leaseId}:${output.id}`)
          .digest("hex")
          .slice(0, 20);
        const parent = dirname(destination);
        const name = basename(destination);
        const stagingName =
          output.kind === "pngSequence"
            ? `.${name}.aster-${token}.tmp`
            : `.${name}.aster-${token}.tmp${extname(destination)}`;
        return [
          output.id,
          {
            output,
            destination,
            stagingPath: join(parent, stagingName),
            backupPath: join(parent, `.${name}.aster-${token}.backup`),
          },
        ];
      }),
    );
  }

  async prepare(): Promise<void> {
    if (this.#prepared) throw new Error("Render output publisher is already prepared");
    try {
      for (const target of this.#targets.values()) {
        const parent = await stat(dirname(target.destination)).catch(() => undefined);
        if (!parent?.isDirectory()) throw new Error("Render output parent must exist");
        await rm(target.stagingPath, { recursive: true, force: true });
        if (await lstat(target.backupPath).catch(() => undefined)) {
          this.#recoveryBackups.add(target.backupPath);
          throw new Error("Render output recovery backup already exists");
        }
        if (target.output.kind === "pngSequence")
          await mkdir(target.stagingPath, { recursive: false });
      }
      this.#prepared = true;
    } catch (error) {
      await this.cleanup();
      throw error;
    }
  }

  /** Accept closed native outputs into the existing all-modules publication transaction. */
  async importNativeOutput(
    outputId: string,
    source: string,
    receipt: NativeProjectExportReceipt,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#requirePrepared();
    if (this.#admission) throw new Error("Native output admission is in progress");
    const pending = this.#importNativeOutput(outputId, source, receipt, signal);
    this.#admission = pending;
    try {
      await pending;
    } finally {
      this.#admission = undefined;
    }
  }

  async #importNativeOutput(
    outputId: string,
    source: string,
    receipt: NativeProjectExportReceipt,
    signal?: AbortSignal,
  ): Promise<void> {
    const target = this.#targets.get(outputId),
      manifest = this.#manifest;
    if (!target || target.nativeAdmission)
      throw new Error("Native output is missing or already admitted");
    const output = target.output;
    const admission = new NativeOutputAdmission({
      receipt,
      expected: {
        format: output.kind === "mp4" ? "mp4" : output.kind === "still" ? "png" : "png-sequence",
        projectSha256: receipt.project.authored_sha256,
        output: source,
        width: manifest.width,
        height: manifest.height,
        frameRate: manifest.frameRate,
        startFrame: output.kind === "still" ? output.frame : manifest.startFrame,
        frames: output.kind === "still" ? 1 : manifest.endFrameExclusive - manifest.startFrame,
        bitrate: output.kind === "mp4" ? Math.round(output.bitrateMbps * 1000000) : 20000000,
        includeAudio: output.kind === "mp4" && output.includeAudio,
      },
      path: (index) =>
        output.kind === "pngSequence"
          ? join(
              target.stagingPath,
              sequenceFileName(output.fileNamePattern, manifest.startFrame + index),
            )
          : target.stagingPath,
    });
    try {
      await admission.copy(signal);
      target.nativeAdmission = admission;
    } catch (error) {
      await rm(target.stagingPath, { recursive: true, force: true });
      if (output.kind === "pngSequence") await mkdir(target.stagingPath);
      throw error;
    }
  }

  async publish(aborted: () => boolean = () => false): Promise<void> {
    this.#requirePrepared();
    if (this.#admission) throw new Error("Native output admission is in progress");
    for (const target of this.#targets.values()) {
      if (!target.nativeAdmission)
        throw new Error(`Render output ${target.output.id} is incomplete`);
      await target.nativeAdmission.verify(aborted);
    }
    assertPublishActive(aborted);
    const backedUp: OutputTarget[] = [];
    const published: OutputTarget[] = [];
    try {
      for (const target of this.#targets.values()) {
        assertPublishActive(aborted);
        const existing = await lstat(target.destination).catch(() => undefined);
        if (existing) {
          const expectedDirectory = target.output.kind === "pngSequence";
          if (existing.isSymbolicLink() || existing.isDirectory() !== expectedDirectory)
            throw new Error("Existing render destination has an incompatible type");
          await rename(target.destination, target.backupPath);
          this.#ownedBackups.add(target.backupPath);
          backedUp.push(target);
        }
        assertPublishActive(aborted);
      }
      for (const target of this.#targets.values()) {
        assertPublishActive(aborted);
        await rename(target.stagingPath, target.destination);
        published.push(target);
        assertPublishActive(aborted);
      }
      this.#published = true;
    } catch (error) {
      const recoveryErrors: unknown[] = [];
      for (const target of published.reverse())
        await rm(target.destination, { recursive: true, force: true }).catch((error) =>
          recoveryErrors.push(error),
        );
      for (const target of backedUp.reverse()) {
        await rename(target.backupPath, target.destination).catch((error) => {
          this.#recoveryBackups.add(target.backupPath);
          recoveryErrors.push(error);
        });
      }
      if (recoveryErrors.length)
        throw new AggregateError(
          [error, ...recoveryErrors],
          "Render output rollback requires recovery; original backups retained",
        );
      throw error;
    }
    // Publication is committed. A failed backup deletion must never roll back valid outputs.
    await Promise.all(
      backedUp.map((target) =>
        rm(target.backupPath, { recursive: true, force: true }).catch(() => {}),
      ),
    );
  }

  async cleanup(): Promise<void> {
    await this.#admission?.catch(() => {});
    await Promise.all(
      [...this.#targets.values()].flatMap((target) => [
        rm(target.stagingPath, { recursive: true, force: true }),
        ...(!this.#ownedBackups.has(target.backupPath) ||
        this.#recoveryBackups.has(target.backupPath)
          ? []
          : [rm(target.backupPath, { recursive: true, force: true })]),
      ]),
    );
  }

  #requirePrepared(): void {
    if (!this.#prepared || this.#published)
      throw new Error("Render output publisher is not writable");
  }
}

function assertPublishActive(aborted: () => boolean): void {
  if (aborted()) throw new Error("Render output publish was cancelled");
}

function validateOutput(output: RenderOutputModule, manifest: RenderJobManifest): void {
  if (output.kind === "mp4") {
    if (output.codec !== "h264") throw new Error("Background RenderHost currently supports H.264");
    if (manifest.width % 2 !== 0 || manifest.height % 2 !== 0)
      throw new Error("H.264 output dimensions must be even");
  } else if (output.kind === "still") {
    if (output.format !== "png")
      throw new Error("Background RenderHost currently supports PNG stills");
    if (output.frame < manifest.startFrame || output.frame >= manifest.endFrameExclusive)
      throw new Error("Still output frame must be inside the manifest range");
  } else sequenceFileName(output.fileNamePattern, manifest.startFrame);
}

function resolveOutputDestination(value: string): string {
  if (!value || value.includes("\0") || !isAbsolute(value))
    throw new Error("Render output destination must be an absolute path");
  return resolve(value);
}

function sequenceFileName(pattern: string, frame: number): string {
  if (!pattern || basename(pattern) !== pattern || extname(pattern).toLowerCase() !== ".png")
    throw new Error("PNG sequence pattern must be a plain .png file name");
  const match = pattern.match(/\[(#+)\]/);
  const number = String(frame + 1).padStart(match?.[1].length ?? 6, "0");
  return match ? pattern.replace(match[0], number) : `${parse(pattern).name}_${number}.png`;
}

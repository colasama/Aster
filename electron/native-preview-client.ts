import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { PREVIEW_TERMINATED } from "../src/core/rendering/native-preview-protocol.js";
import type { NativeTextCaretLayout } from "../src/core/rendering/native-text-caret.js";
import {
  MAX_CHANGE_BYTES,
  type SceneObservation,
  type SceneQuery,
  type SceneUpdate,
} from "../src/core/rendering/scene-protocol.js";
import { MacosPreviewSurface } from "./macos-preview-surface.js";
import {
  MAX_CAPTURE_BYTES,
  MAX_PREVIEW_READBACK_BYTES,
  NativePreviewWire,
  type PreviewCapture,
  type PreviewReadback,
} from "./native-preview-wire.js";

function validPickBoxes(boxes: SceneObservation["pickBoxes"]) {
  return (
    boxes === undefined ||
    (Array.isArray(boxes) &&
      boxes.every(
        ({ id, corners }) =>
          typeof id === "string" &&
          Array.isArray(corners) &&
          corners.length >= 3 &&
          corners.length <= 8 &&
          corners.every(
            (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite),
          ),
      ))
  );
}

export type NativePreviewSource =
  | { kind: "plan"; sha256: string }
  | {
      kind: "project";
      authored_sha256: string;
      runtime_sha256: string;
      scope: string;
      revision: number;
      composition_id: string;
    };
export interface NativePreviewReady {
  type: "ready";
  schema_version: 1;
  generation: number;
  fontGeneration: number;
  caretLayout?: NativeTextCaretLayout;
  width: number;
  height: number;
  slots: number;
  source: NativePreviewSource;
  adapter: Record<string, unknown>;
}
export interface NativePreviewFrame {
  type: "frame";
  sequence: number;
  generation: number;
  time: number | null;
  nt_handle?: number[];
  surface_sequence?: number;
  ioSurface?: Buffer;
  rgba?: Uint8Array;
  render_and_share_ms: number;
  timings?: { prepare_ms: number; raster_ms: number; render_ms: number; share_ms: number };
}
export type NativePreviewReply =
  | NativePreviewReady
  | { type: "resync"; generation: number; reason: string }
  | ({ type: "geometry" } & SceneObservation)
  | {
      type: "capture";
      generation: number;
      time: number;
      format: "png" | "rgba";
      pixels: Uint8Array<ArrayBuffer>;
    }
  | NativePreviewFrame
  | { type: "font_generation"; generation: number }
  | { type: "released"; sequence: number }
  | { type: "stopped" };
type Reply = NativePreviewReply;
interface Pending {
  wire: NativePreviewWire;
  resolve(value: Reply): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

/** One serialized control lane with length-delimited changes and explicit image transfers. */
export class NativePreviewClient {
  readonly ready: Promise<NativePreviewReady>;
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #macos?: MacosPreviewSurface;
  readonly #timeout: number;
  readonly #exit: Promise<void>;
  readonly #leases = new Set<number>();
  #pending?: Pending;
  #current?: NativePreviewReady;
  readonly #readback: boolean;
  #failure?: Error;
  #stopping = false;
  #closed = false;
  #sequence = 0;
  #queued = 0;
  #tail: Promise<unknown> = Promise.resolve();
  #stderr = "";

  constructor(options: {
    executable: string;
    args: readonly string[];
    cwd?: string;
    timeoutMs?: number;
    platform?: NodeJS.Platform;
  }) {
    this.#timeout = options.timeoutMs ?? 120000;
    if (!Number.isSafeInteger(this.#timeout) || this.#timeout < 1 || this.#timeout > 300000)
      throw new Error("Invalid preview timeout");
    const platform = options.platform ?? process.platform;
    this.#readback = platform === "linux";
    if (platform === "darwin") this.#macos = new MacosPreviewSurface();
    this.#child = spawn(
      options.executable,
      [
        ...options.args,
        ...(this.#readback ? ["--preview-readback"] : []),
        "--max-control-bytes",
        "65536",
        "--consumer-pid",
        String(process.pid),
        ...(this.#macos ? ["--mach-service", this.#macos.service] : []),
      ],
      { cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    this.ready = this.#receive(true)
      .then((value) => this.#acceptReady(value, 1))
      .catch((error: unknown) => {
        this.#fail(error);
        throw error;
      });
    this.#child.stdout.on("data", (chunk: Buffer) => {
      if (this.#failure) return;
      try {
        const pending = this.#pending;
        if (!pending) throw new Error("Unsolicited native preview reply");
        const value = pending.wire.push(chunk);
        if (!value) return;
        this.#pending = undefined;
        clearTimeout(pending.timer);
        pending.resolve(value);
      } catch (error) {
        this.#fail(error);
      }
    });
    for (const stream of [this.#child.stdin, this.#child.stdout, this.#child.stderr])
      stream.on("error", (error) => this.#fail(error));
    this.#child.stderr.on("data", (chunk: Buffer) => {
      this.#stderr = (this.#stderr + chunk.toString("utf8")).slice(-16384);
    });
    this.#child.on("error", (error) => this.#fail(error));
    this.#exit = new Promise((resolve) =>
      this.#child.once("close", (code) => {
        this.#closed = true;
        this.#macos?.close();
        if (!this.#stopping || code !== 0 || this.#pending)
          this.#fail(new Error(`Native preview exited (${code}): ${this.#stderr}`));
        resolve();
      }),
    );
  }

  get current(): NativePreviewReady {
    if (!this.#current) throw new Error("Native preview is not ready");
    return this.#current;
  }

  #acceptReady(value: Reply, generation: number): NativePreviewReady {
    const source = value.type === "ready" ? value.source : undefined;
    const validSource =
      source &&
      typeof source === "object" &&
      !Array.isArray(source) &&
      (source.kind === "plan"
        ? typeof source.sha256 === "string" && /^[a-f0-9]{64}$/.test(source.sha256)
        : source.kind === "project" &&
          [source.authored_sha256, source.runtime_sha256].every(
            (hash) => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash),
          ) &&
          [source.scope, source.composition_id].every(
            (id) => typeof id === "string" && id.length > 0 && id.length <= 4096,
          ) &&
          Number.isSafeInteger(source.revision) &&
          source.revision >= 0);
    if (
      value.type !== "ready" ||
      value.schema_version !== 1 ||
      value.generation !== generation ||
      !Number.isSafeInteger(value.fontGeneration) ||
      value.fontGeneration < 0 ||
      ![value.width, value.height].every((v) => Number.isSafeInteger(v) && v > 0 && v <= 16384) ||
      (this.#readback && value.width * value.height * 4 > MAX_PREVIEW_READBACK_BYTES) ||
      !Number.isSafeInteger(value.slots) ||
      value.slots < 1 ||
      value.slots > 3 ||
      !validSource ||
      !value.adapter ||
      typeof value.adapter !== "object"
    )
      throw new Error("Invalid native preview readiness");
    this.#current = Object.freeze({
      ...value,
      source: Object.freeze({ ...value.source }),
      adapter: Object.freeze({ ...value.adapter }),
    });
    return this.#current;
  }

  replace(project: string, request: string): Promise<NativePreviewReady> {
    return this.#enqueue(async () => {
      await this.ready;
      if (this.current.source.kind !== "project")
        throw new Error("Fixed plan cannot replace its source");
      if (this.#leases.size) throw new Error("Drain GPU references before replacing preview");
      const generation = this.current.generation + 1;
      if (
        !Number.isSafeInteger(generation) ||
        ![project, request].every(
          (path) =>
            typeof path === "string" &&
            path.length > 0 &&
            path.length <= 16384 &&
            !path.includes("\0"),
        )
      )
        throw new Error("Invalid preview replacement");
      const reply = await this.#exchange({ type: "replace", generation, project, request });
      if (reply.type === "resync" && reply.generation === this.current.generation)
        throw new Error(reply.reason);
      try {
        return this.#acceptReady(reply, generation);
      } catch (error) {
        throw this.#fail(error);
      }
    });
  }

  applyChanges(input: SceneUpdate): Promise<NativePreviewReady | null> {
    return this.#enqueue(async () => {
      await this.ready;
      const previous = this.current;
      const source = previous.source;
      if (source.kind !== "project" || this.#leases.size)
        throw new Error("Preview cannot accept changes now");
      if (input?.generation !== previous.generation || input.baseRevision !== source.revision)
        return null;
      const generation = previous.generation + 1;
      if (
        !Number.isSafeInteger(generation) ||
        !Number.isSafeInteger(input.revision) ||
        input.revision < 0 ||
        typeof input.payload !== "string" ||
        !input.payload ||
        input.payload.length > MAX_CHANGE_BYTES
      )
        throw new Error("Invalid preview change address or payload");
      const payload = Buffer.from(input.payload);
      if (payload.length > MAX_CHANGE_BYTES) return null;
      const reply = await this.#exchange(
        {
          type: "apply_changes",
          generation,
          base_generation: previous.generation,
          base_revision: source.revision,
          revision: input.revision,
          bytes: payload.length,
        },
        payload,
      );
      if (reply.type === "resync" && reply.generation === previous.generation) return null;
      const expected = createHash("sha256")
        .update(source.runtime_sha256)
        .update(payload)
        .digest("hex");
      if (
        reply.type !== "ready" ||
        reply.source?.kind !== "project" ||
        reply.source.runtime_sha256 !== expected ||
        reply.source.authored_sha256 !== source.authored_sha256 ||
        reply.source.scope !== source.scope ||
        reply.source.composition_id !== source.composition_id ||
        reply.source.revision !== input.revision ||
        previous.width !== reply.width ||
        previous.height !== reply.height
      )
        throw this.#fail(new Error("Native preview change identity differs"));
      try {
        return this.#acceptReady(reply, generation);
      } catch (error) {
        throw this.#fail(error);
      }
    });
  }

  query(input: SceneQuery): Promise<SceneObservation | null> {
    return this.#enqueue(async () => {
      await this.ready;
      const ready = this.current;
      const source = ready.source;
      if (source.kind !== "project" || input?.generation !== ready.generation) return null;
      const { ids, time, compositionId = source.composition_id } = input;
      if (
        !Number.isFinite(time) ||
        !Array.isArray(ids) ||
        ids.length > 64 ||
        ![compositionId, ...ids].every(
          (id) => typeof id === "string" && id.length > 0 && id.length <= 4096,
        )
      )
        throw new Error("Invalid native scene query");
      const command = {
        type: "query" as const,
        generation: ready.generation,
        time,
        query: ids,
        composition_id: compositionId,
        pickBoxes: input.pickBoxes === true,
      };
      if (Buffer.byteLength(JSON.stringify(command)) > 60 * 1024)
        throw new Error("Oversized native scene query");
      const result = await this.#exchange(command);
      if (result.type === "resync" && result.generation === ready.generation) return null;
      if (
        result.type !== "geometry" ||
        result.generation !== ready.generation ||
        result.revision !== source.revision ||
        result.composition_id !== compositionId ||
        result.time !== time ||
        !Array.isArray(result.visibleLayerIds) ||
        !Array.isArray(result.geometry) ||
        result.geometry.length > ids.length ||
        !result.geometry.every((item) => ids.includes(item.id)) ||
        !validPickBoxes(result.pickBoxes)
      )
        throw this.#fail(new Error("Invalid native scene response"));
      return result;
    });
  }

  capture(
    generation: number,
    time: number,
    format: "png" | "rgba",
  ): Promise<Uint8Array<ArrayBuffer>> {
    return this.#enqueue(async () => {
      await this.ready;
      const ready = this.current;
      if (
        ready.source.kind !== "project" ||
        generation !== ready.generation ||
        !Number.isFinite(time) ||
        ready.width * ready.height * 4 > MAX_CAPTURE_BYTES
      )
        throw new Error("Invalid native capture address or extent");
      const reply = await this.#exchange({ type: "capture", generation, time, format });
      if (reply.type !== "capture") throw this.#fail(new Error("Invalid native capture response"));
      return reply.pixels;
    });
  }

  fontGeneration(): Promise<number> {
    return this.#enqueue(async () => {
      await this.ready;
      const reply = await this.#exchange({ type: "font_generation" });
      if (
        reply.type !== "font_generation" ||
        !Number.isSafeInteger(reply.generation) ||
        reply.generation < 1
      )
        throw this.#fail(new Error("Invalid font generation"));
      return reply.generation;
    });
  }

  present(time?: number): Promise<NativePreviewFrame> {
    return this.#enqueue(async () => {
      await this.ready;
      const ready = this.current;
      if (ready.source.kind === "plan" ? time !== undefined : !Number.isFinite(time))
        throw new Error("Preview time is incompatible with its immutable source");
      if (this.#leases.size >= ready.slots) throw new Error("Preview surface leases exhausted");
      if (!Number.isSafeInteger(this.#sequence + 1)) throw new Error("Preview sequence exhausted");
      const sequence = ++this.#sequence;
      const reply = await this.#exchange({
        type: "present",
        sequence,
        generation: ready.generation,
        time,
      });
      if (
        reply.type !== "frame" ||
        reply.sequence !== sequence ||
        reply.generation !== ready.generation ||
        reply.time !== (time ?? null) ||
        (this.#readback
          ? reply.rgba?.byteLength !== ready.width * ready.height * 4
          : this.#macos
            ? reply.surface_sequence !== sequence
            : !Array.isArray(reply.nt_handle) ||
              reply.nt_handle.length !== 8 ||
              !reply.nt_handle.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ||
              !reply.nt_handle.some((v) => v !== 0)) ||
        !Number.isFinite(reply.render_and_share_ms) ||
        reply.render_and_share_ms < 0
      )
        throw this.#fail(new Error("Invalid native preview frame identity"));
      if (this.#macos) {
        try {
          reply.ioSurface = this.#macos.receive(
            this.#child.pid ?? 0,
            sequence,
            ready.width,
            ready.height,
          );
        } catch (error) {
          throw this.#fail(error);
        }
      }
      this.#leases.add(sequence);
      return reply;
    });
  }

  release(sequence: number): Promise<void> {
    return this.#enqueue(async () => {
      if (!this.#leases.has(sequence)) throw new Error("Unknown preview surface lease");
      const reply = await this.#exchange({ type: "release", sequence });
      if (reply.type !== "released" || reply.sequence !== sequence)
        throw this.#fail(new Error("Preview release acknowledgement differs"));
      this.#macos?.release(sequence);
      this.#leases.delete(sequence);
    });
  }

  async close(): Promise<void> {
    await this.#enqueue(async () => {
      await this.ready;
      if (this.#leases.size) throw new Error("Drain GPU references before closing preview");
      this.#stopping = true;
      const reply = await this.#exchange({ type: "shutdown" });
      if (reply.type !== "stopped")
        throw this.#fail(new Error("Native preview shutdown was not acknowledged"));
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.#exit,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Native preview did not exit")), 5000);
        }),
      ]);
      if (this.#failure) throw this.#failure;
    } catch (error) {
      this.#fail(error);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  abort(reason: string): void {
    this.#fail(new Error(reason));
  }

  #enqueue<T>(run: () => Promise<T>): Promise<T> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (this.#closed || this.#stopping || this.#queued >= 8)
      return Promise.reject(new Error("Native preview is closed or its control queue is full"));
    this.#queued++;
    const pending = this.#tail
      .then(async () => {
        if (this.#failure) throw this.#failure;
        return run();
      })
      .finally(() => {
        this.#queued--;
      });
    this.#tail = pending.catch(() => undefined);
    return pending;
  }

  #receive(readiness: boolean, readback?: PreviewReadback | PreviewCapture): Promise<Reply> {
    return new Promise((resolve, reject) => {
      if (this.#pending) return reject(new Error("Preview control lane is already occupied"));
      const timer = setTimeout(
        () => this.#fail(new Error("Native preview reply timed out")),
        this.#timeout,
      );
      this.#pending = { resolve, reject, timer, wire: new NativePreviewWire(readiness, readback) };
    });
  }

  #exchange(
    command:
      | { type: "present"; sequence: number; generation: number; time?: number }
      | { type: "replace"; generation: number; project: string; request: string }
      | { type: "release"; sequence: number }
      | { type: "capture"; generation: number; time: number; format: "png" | "rgba" }
      | { type: "font_generation" }
      | {
          type: "apply_changes";
          generation: number;
          base_generation: number;
          base_revision: number;
          revision: number;
          bytes: number;
        }
      | {
          type: "query";
          generation: number;
          time: number;
          query: string[];
          composition_id: string;
          pickBoxes: boolean;
        }
      | { type: "shutdown" },
    payload?: Buffer,
  ): Promise<Reply> {
    if (this.#failure) return Promise.reject(this.#failure);
    const readback =
      command.type === "capture"
        ? { ...command, width: this.current.width, height: this.current.height }
        : command.type === "present" && this.#readback
          ? {
              generation: command.generation,
              sequence: command.sequence,
              time: command.time ?? null,
              bytes: this.current.width * this.current.height * 4,
            }
          : undefined;
    const reply = this.#receive(
      command.type === "replace" || command.type === "apply_changes" || command.type === "query",
      readback,
    );
    this.#child.stdin.write(`${JSON.stringify(command)}\n`, (error) => {
      if (error) this.#fail(error);
    });
    if (payload)
      this.#child.stdin.write(payload, (error) => {
        if (error) this.#fail(error);
      });
    return reply;
  }

  #fail(error: unknown): Error {
    const first = !this.#failure;
    this.#failure ??= new Error(
      `${PREVIEW_TERMINATED} ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
    if (this.#pending) {
      clearTimeout(this.#pending.timer);
      this.#pending.reject(this.#failure);
      this.#pending = undefined;
    }
    if (first && !this.#closed) {
      // EOF unwinds Rust-owned remote handles even when frames are still leased.
      // No slot is reused after failure; Chromium retains its own resource references.
      this.#child.stdin.end();
      const timer = setTimeout(() => this.#child.kill(), 5000);
      timer.unref();
      void this.#exit?.then(() => clearTimeout(timer));
    }
    return this.#failure;
  }
}

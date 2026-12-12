import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { AsterLogger, LogLevel } from "./logger.js";

const QUIET_BRIDGE_COMMANDS = new Set(["poll_plugin_hot_reload", "save_render_frame"]);
interface BridgeResponse {
  id: number;
  result?: unknown;
  error?: string;
}

interface PendingRequest {
  command: string;
  startedAt: number;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export class DesktopBridge {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #logger: AsterLogger;
  readonly #pending = new Map<number, PendingRequest>();
  #nextId = 1;
  #closed = false;

  constructor(
    executable: string,
    appDataDirectory: string,
    logger: AsterLogger,
    logLevel: LogLevel,
  ) {
    this.#logger = logger;
    this.#child = spawn(executable, ["--app-data-dir", appDataDirectory], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        ASTER_LOG: process.env.ASTER_LOG ?? logLevel,
        ASTER_SESSION_ID: logger.sessionId,
      },
    });
    this.#logger.info("bridge", "process_spawned", { pid: this.#child.pid });
    const output = createInterface({ input: this.#child.stdout });
    output.on("line", (line) => this.#receive(line));
    const diagnostics = createInterface({ input: this.#child.stderr });
    diagnostics.on("line", (line) => this.#logger.ingestBridge(line));
    this.#child.once("error", (error) => this.#fail(error));
    this.#child.once("exit", (code, signal) => {
      if (this.#closed) return;
      this.#logger.error(
        "bridge",
        "process_exited_unexpectedly",
        new Error(`Desktop bridge exited (${signal ?? `code ${String(code)}`})`),
        { code, signal },
      );
      this.#fail(
        new Error(`Aster desktop bridge exited unexpectedly (${signal ?? `code ${String(code)}`})`),
      );
    });
  }

  invoke(command: string, args: Record<string, unknown>): Promise<unknown> {
    if (this.#closed) return Promise.reject(new Error("Aster desktop bridge is unavailable"));
    const id = this.#nextId;
    this.#nextId += 1;
    if (!QUIET_BRIDGE_COMMANDS.has(command))
      this.#logger.debug("bridge", "command_started", { command, requestId: id });
    return new Promise((resolveRequest, rejectRequest) => {
      this.#pending.set(id, {
        command,
        startedAt: Date.now(),
        resolve: resolveRequest,
        reject: rejectRequest,
      });
      const request = `${JSON.stringify({ id, command, args })}\n`;
      this.#child.stdin.write(request, "utf8", (error) => {
        if (!error) return;
        this.#pending.delete(id);
        this.#logger.error("bridge", "command_write_failed", error, { command, requestId: id });
        rejectRequest(error);
      });
    });
  }

  dispose(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#logger.info("bridge", "process_stopping", { pendingRequests: this.#pending.size });
    this.#child.stdin.end();
    this.#child.kill();
    this.#rejectPending(new Error("Aster desktop bridge stopped"));
  }

  #receive(line: string): void {
    let response: BridgeResponse;
    try {
      response = JSON.parse(line) as BridgeResponse;
    } catch (error) {
      this.#fail(new Error("Aster desktop bridge returned malformed JSON", { cause: error }));
      return;
    }
    if (!Number.isSafeInteger(response.id)) {
      this.#fail(new Error("Aster desktop bridge returned an invalid response id"));
      return;
    }
    const pending = this.#pending.get(response.id);
    if (!pending) {
      this.#logger.warn("bridge", "unknown_response", { requestId: response.id });
      return;
    }
    this.#pending.delete(response.id);
    const durationMs = Date.now() - pending.startedAt;
    if (typeof response.error === "string") {
      this.#logger.warn("bridge", "command_failed", {
        command: pending.command,
        requestId: response.id,
        durationMs,
        error: response.error,
      });
      pending.reject(new Error(response.error));
    } else {
      if (!QUIET_BRIDGE_COMMANDS.has(pending.command))
        this.#logger.debug("bridge", "command_completed", {
          command: pending.command,
          requestId: response.id,
          durationMs,
        });
      pending.resolve(response.result);
    }
  }

  #fail(error: Error): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#logger.error("bridge", "process_failed", error, { pendingRequests: this.#pending.size });
    this.#rejectPending(error);
  }

  #rejectPending(error: Error): void {
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
  }
}

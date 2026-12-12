import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { SourceRequest, SourceResult } from "../src/desktop/source-protocol.js";

/** One worker owns the compile cache. Serialize writes and recover after a failed request. */
export class SourceClient {
  #worker?: Worker;
  #tail: Promise<unknown> = Promise.resolve();

  request(request: SourceRequest): Promise<SourceResult> {
    const result = this.#tail.then(() => this.#execute(request));
    this.#tail = result.catch(() => undefined);
    return result;
  }

  withMedia(materialize: (path: string, document: unknown) => Promise<unknown>) {
    return {
      request: async (input: SourceRequest) => {
        let mediaRoot: string | undefined;
        try {
          if (
            (input.type === "create" || input.type === "replace") &&
            input.document &&
            typeof input.document === "object" &&
            "mediaImports" in input.document
          ) {
            mediaRoot = await mkdtemp(join(tmpdir(), "aster-import-"));
            await materialize(mediaRoot, input.document);
          }
          // Only the trusted host can supply a staging directory to the worker.
          const request = { ...input, mediaRoot };
          return await this.request(request);
        } finally {
          if (mediaRoot) await rm(mediaRoot, { force: true, recursive: true });
        }
      },
    };
  }

  async close(): Promise<void> {
    await this.#tail;
    const worker = this.#worker;
    this.#worker = undefined;
    await worker?.terminate();
  }

  #execute(input: SourceRequest): Promise<SourceResult> {
    this.#worker ??= new Worker(new URL("../source/worker.js", import.meta.url));
    const worker = this.#worker;
    return new Promise<SourceResult>((resolve, reject) => {
      const remove = () => {
        worker.off("message", answer);
        worker.off("error", fail);
        worker.off("exit", exit);
      };
      const fail = (error: Error) => {
        remove();
        this.#worker = undefined;
        reject(error);
      };
      const exit = (status: number) => fail(new Error(`Source worker exited (${status})`));
      const answer = (value: { result: SourceResult; error?: string }) => {
        remove();
        if (value.error) reject(new Error(value.error));
        else resolve(value.result);
      };
      worker.once("message", answer);
      worker.once("error", fail);
      worker.once("exit", exit);
      try {
        worker.postMessage(input);
      } catch (error) {
        remove();
        reject(error);
      }
    });
  }
}

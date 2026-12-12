import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type IpcMainInvokeEvent, ipcMain, type WebContents } from "electron";
import type { SourceRequest } from "../src/desktop/source-protocol.js";
import { renderPathKey } from "./render-queue-paths.js";
import { SourceClient } from "./source-client.js";
import { watchSource } from "./source-watch.js";

interface HostOptions {
  editor: () => WebContents | undefined;
  grants: Set<string>;
  materialize: (path: string, document: unknown) => Promise<unknown>;
}

export class SourceHost {
  #client = new SourceClient();
  #stop?: () => void;
  #roots = new Map<string, string>();

  projectPath(path: string) {
    return this.#roots.get(renderPathKey(path)) ?? path;
  }

  register({ editor, grants, materialize }: HostOptions) {
    function authorize(event: IpcMainInvokeEvent, path: string | null) {
      if (event.sender !== editor() || event.senderFrame !== event.sender.mainFrame)
        throw new Error("Source projects require the editor window");
      if (path !== null && !grants.has(renderPathKey(path)))
        throw new Error("Project directory was not selected");
    }

    ipcMain.handle("aster:source-detect", (event, root: string) => {
      authorize(event, root);
      return existsSync(join(root, "project.ts"));
    });
    ipcMain.handle("aster:source-watch", (event, root: string | null) => {
      authorize(event, root);
      this.#stop?.();
      this.#stop = root
        ? watchSource(root, () => editor()?.send("aster:source-changed", root))
        : undefined;
    });
    ipcMain.handle("aster:source-request", async (event, input: SourceRequest) => {
      authorize(event, input.root);
      if (
        !["build", "create", "fork", "read", "sync", "restore", "replace", "edit"].includes(
          input.type,
        )
      )
        throw new Error("Unsupported source request");
      if (input.type === "fork") authorize(event, input.previousRoot);
      if (input.type === "create" && input.previousBundle) authorize(event, input.previousBundle);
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
        // Only the main process can supply a staging directory to the worker.
        const request = { ...input, mediaRoot };
        const result = await this.#client.request(request);
        const bundle = renderPathKey(result.bundle);
        grants.add(bundle);
        this.#roots.set(bundle, result.root);
        return result;
      } finally {
        if (mediaRoot) await rm(mediaRoot, { force: true, recursive: true });
      }
    });
  }

  async close() {
    this.#stop?.();
    await this.#client.close();
  }
}

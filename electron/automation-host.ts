import { randomUUID } from "node:crypto";
import { type BrowserWindow, ipcMain } from "electron";
import type { AutomationRequest } from "../src/ai/automation-protocol.js";
import { EditError } from "../src/ai/edit-limits.js";
import { automationRouter } from "./automation-router.js";
import { type AutomationCall, startAutomationServer } from "./automation-server.js";
import type { NativeQueueExportRuntime } from "./native-queue-export.js";
export async function startAutomationHost(options: {
  port: number;
  window: () => BrowserWindow | undefined;
  runtime: NativeQueueExportRuntime;
  authorize: (path: string, media: boolean) => void;
}) {
  const pending = new Map<
    string,
    { rendererId: number; resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  const cancel = (clientId: string, discard = false) =>
    options.window()?.webContents.send("aster:automation-cancel", clientId, discard);
  ipcMain.handle("aster:automation-response", (event, value: unknown) => {
    if (
      !value ||
      typeof value !== "object" ||
      !("requestId" in value) ||
      typeof value.requestId !== "string"
    )
      throw new Error("Invalid automation response");
    const request = pending.get(value.requestId);
    if (!request || request.rendererId !== event.sender.id)
      throw new Error("Unknown automation response owner");
    if (JSON.stringify(value).length > 48 * 1024 * 1024)
      throw new Error("Automation response exceeds its budget");
    if ("error" in value && typeof value.error === "string") {
      const details =
        "errorDetails" in value
          ? (value.errorDetails as { code: string; details: Record<string, unknown> })
          : undefined;
      request.reject(
        new EditError(details?.code ?? "execution_failed", value.error, details?.details),
      );
    } else request.resolve("result" in value ? value.result : undefined);
    pending.delete(value.requestId);
  });

  function renderer(call: AutomationCall, signal: AbortSignal): Promise<unknown> {
    signal.throwIfAborted();
    const window = options.window();
    if (!window || window.isDestroyed() || window.webContents.isLoadingMainFrame())
      throw new Error("Open Aster and wait for the editor to finish loading");
    const request: AutomationRequest = { ...call, requestId: randomUUID() };
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        pending.delete(request.requestId);
        signal.removeEventListener("abort", abort);
        window.webContents.off("destroyed", destroyed);
      };
      const abort = () => {
        cleanup();
        cancel(call.clientId);
        reject(new Error("Automation request cancelled"));
      };
      const destroyed = () => {
        cleanup();
        reject(new Error("Aster editor closed during automation"));
      };
      pending.set(request.requestId, {
        rendererId: window.webContents.id,
        resolve: (value) => {
          cleanup();
          resolve(value);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      signal.addEventListener("abort", abort, { once: true });
      window.webContents.once("destroyed", destroyed);
      window.webContents.send("aster:automation-request", request);
    });
  }

  try {
    const server = await startAutomationServer({
      port: options.port,
      execute: automationRouter(options, renderer),
      cancel,
    });
    return {
      port: server.port,
      status: server.status,
      close: async () => {
        await server.close();
        for (const entry of pending.values()) entry.reject(new Error("Aster automation stopped"));
        pending.clear();
        ipcMain.removeHandler("aster:automation-response");
      },
    };
  } catch (error) {
    ipcMain.removeHandler("aster:automation-response");
    throw error;
  }
}

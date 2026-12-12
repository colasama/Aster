import { ipcMain, type WebContents } from "electron";
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Resolve the current owner on each invocation, including after a window recreation. */
export class EditorIpc {
  constructor(private readonly owner: () => WebContents | undefined) {}
  handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]) {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== this.owner() || event.senderFrame !== event.sender.mainFrame)
        throw new Error("IPC requires the active editor main frame");
      return listener(event, ...args);
    });
  }
}

import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { expect, it, vi } from "vitest";

const { handle } = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: { handle } }));

import { registerFontAccess } from "./font-access";

it("restricts both native font inventory views to the primary editor frame", async () => {
  const contents = { mainFrame: {} };
  const read = vi.fn(async () => ({ generation: 1, fonts: [], names: ["Family"] }));
  registerFontAccess(() => ({ webContents: contents }) as unknown as BrowserWindow, read);
  for (const [, listener] of handle.mock.calls) {
    await expect(
      listener({ sender: contents, senderFrame: {} } as unknown as IpcMainInvokeEvent),
    ).rejects.toThrow("restricted");
    await expect(
      listener({ sender: {}, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent),
    ).rejects.toThrow("restricted");
  }
  expect(read).not.toHaveBeenCalled();
  const event = {
    sender: contents,
    senderFrame: contents.mainFrame,
  } as unknown as IpcMainInvokeEvent;
  const results = await Promise.all(handle.mock.calls.map(([, listener]) => listener(event)));
  expect(results).toEqual([[], ["Family"]]);
  expect(read).toHaveBeenCalledTimes(1);
});

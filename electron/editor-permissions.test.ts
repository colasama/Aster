import type { BrowserWindow, WebContents } from "electron";
import { describe, expect, it } from "vitest";
import { editorPermissionAllowed } from "./editor-permissions.js";

function editorWindow(contents: WebContents): BrowserWindow {
  return { webContents: contents } as BrowserWindow;
}

describe("editorPermissionAllowed", () => {
  const contents = {} as WebContents;
  const window = () => editorWindow(contents);

  it("allows local fonts and sanitized clipboard writes for the editor", () => {
    expect(editorPermissionAllowed(contents, "local-fonts", window)).toBe(true);
    expect(editorPermissionAllowed(contents, "clipboard-sanitized-write", window)).toBe(true);
  });

  it("denies clipboard reads and unlisted permissions", () => {
    expect(editorPermissionAllowed(contents, "clipboard-read", window)).toBe(false);
    expect(editorPermissionAllowed(contents, "media", window)).toBe(false);
    expect(editorPermissionAllowed(contents, "unknown", window)).toBe(false);
  });

  it("denies listed permissions for other windows", () => {
    const other = {} as WebContents;
    expect(editorPermissionAllowed(other, "clipboard-sanitized-write", window)).toBe(false);
    expect(editorPermissionAllowed(contents, "clipboard-sanitized-write", () => undefined)).toBe(
      false,
    );
  });
});

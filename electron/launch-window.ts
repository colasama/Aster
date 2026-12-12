import { join } from "node:path";
import { app, BrowserWindow } from "electron";
import type { AppPreferences } from "../src/desktop/preferences.js";

export function createLaunchWindow(preferences: AppPreferences) {
  const splash = new BrowserWindow({
    title: "Aster",
    width: 720,
    height: 405,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#080812",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: "aster-launch",
    },
  });
  splash.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  splash.webContents.on("will-navigate", (event) => event.preventDefault());
  const close = () => {
    if (!splash.isDestroyed()) splash.destroy();
  };
  let shownAt: number | undefined;
  splash.once("ready-to-show", () => {
    if (splash.isDestroyed()) return;
    shownAt = performance.now();
    splash.showInactive();
  });
  void splash
    .loadFile(join(app.getAppPath(), app.isPackaged ? "dist" : "public", "launch.html"), {
      query: {
        locale: preferences.locale ?? app.getLocale(),
        version: app.getVersion().split("+")[0],
        motion: preferences.reducedMotion ? "off" : "on",
      },
    })
    .catch(close);

  return {
    close,
    reveal(editor: BrowserWindow, maximized: boolean) {
      const show = () => {
        if (editor.isDestroyed() || editor.isVisible()) {
          close();
          return;
        }
        editor.once("closed", close);
        editor.once("show", () => {
          editor.off("closed", close);
          close();
        });
        if (maximized) editor.maximize();
        editor.show();
      };
      // Avoid flashing the artwork on warm starts. Initialization runs concurrently.
      const remaining = shownAt === undefined ? 0 : 650 - (performance.now() - shownAt);
      if (remaining > 0 && !splash.isDestroyed()) setTimeout(show, remaining);
      else show();
    },
  };
}

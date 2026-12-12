import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, ipcMain } from "electron";
import { NativePreviewBroker } from "../../dist-electron/electron/native-preview-broker.js";
import { NativePreviewClient } from "../../dist-electron/electron/native-preview-client.js";
import { defaultCli, mediaArgs, root } from "../golden-cases.mjs";

const work = process.argv[2];
app.setPath("userData", work);
app.dock?.hide();
app
  .whenReady()
  .then(run)
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });

async function run() {
  const { project, ...config } = JSON.parse(readFileSync(join(work, "input.json"), "utf8"));
  const page = join(work, "index.html");
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: join(root, "dist-electron/electron/preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  const start = performance.now();
  const client = new NativePreviewClient({
    executable: defaultCli,
    args: [
      "preview-project",
      "--project",
      project,
      "--request",
      join(work, "request.json"),
      ...mediaArgs,
    ],
  });
  const broker = new NativePreviewBroker(client);
  try {
    const ready = await client.ready;
    const startup = performance.now() - start;
    function validate(event) {
      const frame = window.webContents.mainFrame;
      if (event.senderFrame !== frame || frame.url !== pathToFileURL(page).href)
        throw new Error("Unknown benchmark caller");
      return frame;
    }
    ipcMain.handle("aster:gpu-memory-devices", (event) => {
      validate(event);
      return [];
    });
    ipcMain.handle("aster:native-preview-open", (event) => {
      validate(event);
      return { ...config, ready };
    });
    ipcMain.handle("aster:native-preview-present", (event, id, time, request) => {
      const frame = validate(event);
      if (id !== config.id || !Number.isSafeInteger(request) || !Number.isFinite(time))
        throw new Error("Invalid benchmark request");
      return broker.present(frame, { id, request }, time);
    });
    await window.loadFile(page);
    const measurements = await window.webContents.executeJavaScript("AsterBench.measure()");
    await broker.close();
    console.log(JSON.stringify({ startup, adapter: ready.adapter, ...measurements }));
  } catch (error) {
    client.abort("Benchmark failed");
    console.error(error);
    process.exitCode = 1;
  } finally {
    window.destroy();
    app.exit(process.exitCode || 0);
  }
}

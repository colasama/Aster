import { existsSync, mkdirSync } from "node:fs";
import { access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  screen,
  session,
  shell,
} from "electron";
import type {
  AppPreferences,
  PersistedWindowState,
  UserPreferencePatch,
} from "../src/desktop/preferences.js";
import { EMPTY_RENDER_MEDIA_SNAPSHOT } from "../src/render-queue/render-media-codec.js";
import { type UiScale, uiScaleFactor } from "../src/ui/ui-scale.js";
import { FullAccessGrantManager } from "./agent-grants.js";
import { PiAgentHost } from "./agent-host.js";
import { registerAgentIpc } from "./agent-ipc.js";
import { AppPreferencesStore } from "./app-preferences.js";
import {
  ASSET_SCHEME,
  ASSET_SCHEME_REGISTRATION,
  createAssetProtocolHandler,
} from "./asset-protocol.js";
import { startAutomationHost } from "./automation-host.js";
import { AutomationSettingsController } from "./automation-settings.js";
import { DesktopBridge } from "./desktop-bridge.js";
import { DesktopPaths } from "./desktop-paths.js";
import { openDesktopQueue, registerQueueIpc } from "./desktop-queue.js";
import { createDiagnosticBundle, writeDiagnosticBundle } from "./diagnostics.js";
import { EditorIpc, isRecord } from "./editor-ipc.js";
import { registerEditorPermissions } from "./editor-permissions.js";
import { registerFontAccess } from "./font-access.js";
import { fullAccessDesktopBridgeRequest } from "./full-access-aster-tools.js";
import { describeFullAccessTarget, FullAccessToolService } from "./full-access-tools.js";
import { detectGpuMemoryDevices } from "./gpu-memory.js";
import { startupGpuSwitch } from "./gpu-preference.js";
import { createLaunchWindow } from "./launch-window.js";
import { fetchLocalAsset } from "./local-file-response.js";
import { AsterLogger, isRendererLogPayload, parseLogLevel } from "./logger.js";
import { materializePreviewAssets } from "./native-preview-assets.js";
import { NativePreviewHost } from "./native-preview-host.js";
import type { ResolvePreviewPlugins } from "./native-preview-plugins.js";
import { NativeQueueHostFactory } from "./native-queue-host.js";
import { nativeRenderRuntime } from "./native-render-runtime.js";
import { developmentProfileDirectory } from "./profile-paths.js";
import { authorizeProjectMediaExternalPaths } from "./project-media-authorization.js";
import type { RenderMediaSnapshotStore } from "./render-media-snapshot-store.js";
import type { RenderQueueManager } from "./render-queue-manager.js";
import { renderPathKey } from "./render-queue-paths.js";
import { SourceHost } from "./source-host.js";

const DEVELOPMENT_URL = "http://127.0.0.1:1420";
protocol.registerSchemesAsPrivileged([ASSET_SCHEME_REGISTRATION]);

let desktopBridge: DesktopBridge | undefined;
let piAgentHost: PiAgentHost | undefined;
let applicationLogger: AsterLogger | undefined;
let appPreferences: AppPreferencesStore | undefined;
let renderQueueManager: RenderQueueManager | undefined;
let nativeQueueHost: NativeQueueHostFactory | undefined;
let nativePreviewHost: NativePreviewHost | undefined;
let automationSettings: AutomationSettingsController | undefined;
let primaryWindow: BrowserWindow | undefined;
let launchWindow: ReturnType<typeof createLaunchWindow> | undefined;
let activeProjectPath: string | undefined;
let rendererRecoveryDialogOpen = false;
const MAX_PENDING_PROJECT_OPEN_REQUESTS = 32;
const pendingProjectOpenRequests: ProjectOpenRequest[] = [];
const documentStates = new Map<number, DocumentState>();
const closeAllowed = new Set<number>();
const closePromptActive = new Set<number>();
const closeAuthorizationPending = new Set<number>();
const fullAccessGrants = new FullAccessGrantManager();
const fullAccessTools = new FullAccessToolService(async (toolName, input, signal) => {
  if (signal.aborted) throw new Error("Full Access Aster tool was cancelled");
  if (!desktopBridge) throw new Error("Aster desktop bridge is unavailable");
  const request = fullAccessDesktopBridgeRequest(toolName, input);
  const result = await desktopBridge.invoke(request.command, request.arguments);
  if (signal.aborted) throw new Error("Full Access Aster tool was cancelled");
  if (toolName === "unpack_project" && typeof result === "string") paths.grantPath(result);
  if (toolName === "link_project_asset") paths.collectAssetPaths(result);
  return result;
});
const paths = new DesktopPaths();
const { allowedAssets, grantedPaths } = paths;
const sourceHost = new SourceHost();

interface ProjectOpenRequest {
  path?: string;
  recoverAutosave: boolean;
}

interface DocumentState {
  dirty: boolean;
  projectName: string;
}

function bridgeExecutable(): string {
  const name = process.platform === "win32" ? "aster-desktop-bridge.exe" : "aster-desktop-bridge";
  if (app.isPackaged) return join(process.resourcesPath, "bin", name);
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const debug = join(projectRoot, "target", "debug", name);
  const release = join(projectRoot, "target", "release", name);
  return existsSync(debug) ? debug : release;
}

function ffmpegExecutable(): string {
  const name = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  if (app.isPackaged) {
    const bundled = join(process.resourcesPath, "bin", name);
    if (existsSync(bundled)) return bundled;
  }
  return process.env.ASTER_FFMPEG_PATH || name;
}

function queueProjectOpen(request: ProjectOpenRequest): void {
  const path = request.path ? resolve(request.path) : undefined;
  if (path) paths.grantPath(path);
  const key = `${path ?? "recovery"}:${String(request.recoverAutosave)}`;
  if (
    !pendingProjectOpenRequests.some(
      (candidate) =>
        `${candidate.path ? resolve(candidate.path) : "recovery"}:${String(candidate.recoverAutosave)}` ===
        key,
    )
  ) {
    pendingProjectOpenRequests.push({ ...request, ...(path ? { path } : {}) });
    if (pendingProjectOpenRequests.length > MAX_PENDING_PROJECT_OPEN_REQUESTS)
      pendingProjectOpenRequests.splice(
        0,
        pendingProjectOpenRequests.length - MAX_PENDING_PROJECT_OPEN_REQUESTS,
      );
  }
  notifyProjectOpenAvailable();
}

function notifyProjectOpenAvailable(): void {
  const window = primaryWindow;
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send("aster:project-open-available");
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function projectPathsFromCommandLine(commandLine: readonly string[]): string[] {
  return commandLine.flatMap((argument) => {
    if (!argument || argument.length > 4096 || argument.startsWith("-")) return [];
    const path = resolve(argument);
    if (path.toLowerCase().endsWith(".aster") && existsSync(path)) return [path];
    if (path.endsWith("/project.ts") || path.endsWith("\\project.ts"))
      return existsSync(path) ? [dirname(path)] : [];
    return existsSync(join(path, "project.ts")) ? [path] : [];
  });
}

function parseDocumentState(value: unknown): DocumentState {
  if (
    !isRecord(value) ||
    typeof value.dirty !== "boolean" ||
    typeof value.projectName !== "string" ||
    value.projectName.length > 512
  )
    throw new Error("Document state is invalid");
  return { dirty: value.dirty, projectName: value.projectName };
}

async function recordRecentProject(path: string): Promise<AppPreferences | undefined> {
  activeProjectPath = resolve(sourceHost.projectPath(path));
  const preferences = await appPreferences?.recordRecentProject(activeProjectPath);
  if (activeProjectPath.toLocaleLowerCase().endsWith(".aster"))
    app.addRecentDocument(activeProjectPath);
  return preferences;
}

async function confirmUnsavedChanges(
  owner: BrowserWindow | undefined,
  projectName: string,
): Promise<"save" | "discard" | "cancel"> {
  const locale = appPreferences?.snapshot().locale;
  const chinese = locale === "zh-CN";
  const options = {
    type: "warning" as const,
    title: chinese ? "未保存的更改" : "Unsaved changes",
    message: chinese
      ? `要保存对“${projectName}”的更改吗？`
      : `Do you want to save changes to “${projectName}”?`,
    detail: chinese
      ? "不保存将丢弃自上次保存后的更改。自动恢复快照也会被清除。"
      : "Choosing Don’t Save discards changes made since the last save and clears the recovery snapshot.",
    buttons: chinese ? ["取消", "不保存", "保存"] : ["Cancel", "Don’t Save", "Save"],
    defaultId: 2,
    cancelId: 0,
    noLink: true,
  };
  const result = owner
    ? await dialog.showMessageBox(owner, options)
    : await dialog.showMessageBox(options);
  return result.response === 2 ? "save" : result.response === 1 ? "discard" : "cancel";
}

function visibleWindowState(
  saved: PersistedWindowState | undefined,
): PersistedWindowState | undefined {
  if (!saved) return undefined;
  const candidate = { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
  const display = screen.getDisplayMatching(candidate);
  const intersects =
    candidate.x + candidate.width >= display.workArea.x + 80 &&
    candidate.x <= display.workArea.x + display.workArea.width - 80 &&
    candidate.y + candidate.height >= display.workArea.y + 60 &&
    candidate.y <= display.workArea.y + display.workArea.height - 60;
  const workArea = intersects ? display.workArea : screen.getPrimaryDisplay().workArea;
  const width = Math.min(Math.max(candidate.width, 1_100), workArea.width);
  const height = Math.min(Math.max(candidate.height, 700), workArea.height);
  return {
    x: Math.min(Math.max(candidate.x, workArea.x), workArea.x + workArea.width - width),
    y: Math.min(Math.max(candidate.y, workArea.y), workArea.y + workArea.height - height),
    width,
    height,
    maximized: saved.maximized,
  };
}

function registerAssetProtocol(): void {
  protocol.handle(
    ASSET_SCHEME,
    createAssetProtocolHandler({
      allowedAssets,
      fetchFile: fetchLocalAsset,
    }),
  );
}

function registerIpc(
  logger: AsterLogger,
  preferences: AppPreferencesStore,
  renderQueue: RenderQueueManager,
  mediaSnapshots: RenderMediaSnapshotStore,
  desktopBridge: DesktopBridge,
  piAgentHost: PiAgentHost,
): void {
  const editor = new EditorIpc(() => primaryWindow?.webContents);

  ipcMain.on("aster:log", (event, value: unknown) => {
    if (!isRendererLogPayload(value)) {
      logger.warn("ipc", "renderer_log_rejected", { rendererId: event.sender.id });
      return;
    }
    logger.ingestRenderer(value, event.sender.id);
  });

  sourceHost.register({
    editor: () => primaryWindow?.webContents,
    grants: grantedPaths,
    materialize: async (path, project) => {
      authorizeProjectMediaExternalPaths(project, { allowedAssets });
      return desktopBridge.invoke("save_project", { path, project });
    },
  });
  editor.handle("aster:preferences-get", () => preferences.snapshot());
  editor.handle("aster:gpu-memory-devices", () => detectGpuMemoryDevices());

  registerQueueIpc(editor, renderQueue, mediaSnapshots, paths);
  editor.handle("aster:preferences-update", async (_event, value: unknown) => {
    if (!isRecord(value)) throw new Error("Application preferences update must be an object");
    const updated = await preferences.updateUserPreferences(value as UserPreferencePatch);
    applyUiScaleToAllWindows(updated.uiScale);
    return updated;
  });

  editor.handle("aster:preferences-migrate-legacy", async (_event, value: unknown) => {
    if (!isRecord(value)) throw new Error("Legacy application preferences must be an object");
    const updated = await preferences.migrateLegacyRendererPreferences(
      value as UserPreferencePatch,
    );
    applyUiScaleToAllWindows(updated.uiScale);
    return updated;
  });

  editor.handle("aster:project-authorize-recent", async (_event, value: unknown) => {
    if (typeof value !== "string" || value.length > 4_096) return false;
    const normalized = renderPathKey(value);
    const known = preferences
      .snapshot()
      .recentProjects.some((path) => renderPathKey(path) === normalized);
    if (!known) return false;
    if (!existsSync(resolve(value))) {
      await preferences.removeRecentProject(value);
      return false;
    }
    paths.grantPath(value);
    return true;
  });

  editor.handle("aster:project-remember", (_event, value: unknown) => {
    if (
      typeof value !== "string" ||
      value.length > 4_096 ||
      !grantedPaths.has(renderPathKey(value))
    )
      throw new Error("Recent project path is not authorized");
    return recordRecentProject(value);
  });

  editor.handle("aster:project-forget-active", () => {
    activeProjectPath = undefined;
  });

  editor.handle("aster:project-open-take", () => pendingProjectOpenRequests.shift());
  editor.handle("aster:startup-autosave", async () => {
    const { lastProjectPath: path, recentProjects } = preferences.snapshot();
    if (!path || !recentProjects.includes(path)) return false;
    // A source project stores recovery beside the compiled snapshot. Do not compile it
    // on startup just to find out whether a recovery candidate exists.
    const source = await access(join(path, "project.ts")).then(
      () => true,
      () => false,
    );
    return access(join(path, source ? ".aster" : "", "project.autosave.json")).then(
      () => true,
      () => false,
    );
  });

  ipcMain.on("aster:document-state", (event, value: unknown) => {
    try {
      const state = parseDocumentState(value);
      documentStates.set(event.sender.id, state);
      BrowserWindow.fromWebContents(event.sender)?.setTitle(
        `${state.dirty ? "• " : ""}${state.projectName} — Aster`,
      );
    } catch (error) {
      logger.warn("ipc", "document_state_rejected", {
        rendererId: event.sender.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  editor.handle("aster:document-confirm-replace", (event, value: unknown) => {
    const state = parseDocumentState(value);
    documentStates.set(event.sender.id, state);
    if (!state?.dirty) return "discard";
    return confirmUnsavedChanges(
      BrowserWindow.fromWebContents(event.sender) ?? undefined,
      state.projectName,
    );
  });

  editor.handle("aster:document-confirm-close", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return;
    if (!closeAuthorizationPending.delete(window.id))
      throw new Error("No document close confirmation is pending");
    closeAllowed.add(window.id);
    documentStates.set(event.sender.id, {
      ...(documentStates.get(event.sender.id) ?? { projectName: "Untitled Project" }),
      dirty: false,
    });
    window.close();
  });

  editor.handle("aster:document-confirm-recovery", async (event, projectName: unknown) => {
    if (typeof projectName !== "string" || projectName.length > 512)
      throw new Error("Recovery project name is invalid");
    const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const chinese = preferences.snapshot().locale === "zh-CN";
    const options = {
      type: "question" as const,
      title: chinese ? "恢复未保存的项目" : "Recover unsaved project",
      message: chinese
        ? `Aster 找到了“${projectName}”的自动恢复快照。`
        : `Aster found an autosaved recovery snapshot for “${projectName}”.`,
      detail: chinese
        ? "该快照可能来自上一次异常退出。是否恢复？"
        : "It may be from an interrupted previous session. Do you want to recover it?",
      buttons: chinese ? ["丢弃", "恢复"] : ["Discard", "Recover"],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
    };
    const result = owner
      ? await dialog.showMessageBox(owner, options)
      : await dialog.showMessageBox(options);
    return result.response === 1;
  });

  editor.handle("aster:diagnostics-export", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const defaultPath = `Aster-${app.getVersion()}-diagnostics.json`;
    const result = owner
      ? await dialog.showSaveDialog(owner, {
          title: "Export Aster diagnostics",
          defaultPath,
          filters: [{ name: "Aster diagnostics", extensions: ["json"] }],
        })
      : await dialog.showSaveDialog({
          title: "Export Aster diagnostics",
          defaultPath,
          filters: [{ name: "Aster diagnostics", extensions: ["json"] }],
        });
    if (result.canceled || !result.filePath) return undefined;
    await logger.flush();
    const bundle = await createDiagnosticBundle({
      version: app.getVersion(),
      platform: process.platform,
      architecture: process.arch,
      gpuFeatureStatus: app.getGPUFeatureStatus(),
      gpuInfo: await app.getGPUInfo("basic"),
      preferences: preferences.snapshot(),
      logFile: logger.filePath,
    });
    await writeDiagnosticBundle(result.filePath, bundle);
    logger.info("diagnostics", "bundle_exported");
    return result.filePath;
  });

  paths.register(editor, desktopBridge, logger, recordRecentProject);
  registerAgentIpc(editor, logger, piAgentHost, fullAccessGrants, fullAccessTools);
  editor.handle("aster:window-minimize", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  editor.handle("aster:window-toggle-maximize", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return false;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
    return window.isMaximized();
  });

  editor.handle("aster:window-is-maximized", (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false;
  });

  editor.handle("aster:window-close", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });
}

function applyUiScaleToAllWindows(scale: UiScale): void {
  for (const window of BrowserWindow.getAllWindows()) applyUiScaleToWindow(window, scale);
}

function applyUiScaleToWindow(window: BrowserWindow, scale: UiScale): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.setZoomFactor(uiScaleFactor(scale));
  sendDisplayMetrics(window, scale);
}

function sendDisplayMetrics(window: BrowserWindow, scale: UiScale): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  const display = screen.getDisplayMatching(window.getBounds());
  const deviceScaleFactor = display.scaleFactor;
  window.webContents.send("aster:display-metrics-changed", {
    deviceScaleFactor,
    effectiveScaleFactor: deviceScaleFactor * uiScaleFactor(scale),
    uiScale: scale,
    currentDisplayId: String(display.id),
  });
}

async function createWindow(
  logger: AsterLogger,
  preferences: AppPreferencesStore,
): Promise<BrowserWindow> {
  const restored = visibleWindowState(preferences.snapshot().windowState);
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const window = new BrowserWindow({
    title: "Aster — Untitled Project",
    show: !launchWindow,
    frame: false,
    autoHideMenuBar: true,
    width: restored?.width ?? 1440,
    height: restored?.height ?? 900,
    ...(restored ? { x: restored.x, y: restored.y } : {}),
    minWidth: Math.min(1_100, primaryWorkArea.width),
    minHeight: Math.min(700, primaryWorkArea.height),
    backgroundColor: "#111216",
    webPreferences: {
      preload: join(dirname(fileURLToPath(import.meta.url)), "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  const uiScale = preferences.snapshot().uiScale;
  window.webContents.setZoomFactor(uiScaleFactor(uiScale));
  primaryWindow = window;
  const rendererId = window.webContents.id;
  let windowStateTimer: NodeJS.Timeout | undefined;
  const persistWindowState = () => {
    if (window.isDestroyed()) return;
    const bounds = window.isMaximized() ? window.getNormalBounds() : window.getBounds();
    void preferences
      .saveWindowState({ ...bounds, maximized: window.isMaximized() })
      .catch((error: unknown) =>
        logger.warn("preferences", "window_state_save_failed", { error: String(error) }),
      );
  };
  const scheduleWindowState = () => {
    if (windowStateTimer) clearTimeout(windowStateTimer);
    windowStateTimer = setTimeout(persistWindowState, 400);
  };
  const sendMaximizedState = () => {
    if (!window.isDestroyed()) {
      window.webContents.send("aster:window-maximized", window.isMaximized());
    }
  };
  const handleDisplayMetricsChange = (
    _event: Electron.Event,
    display: Electron.Display,
    changedMetrics: string[],
  ) => {
    if (!changedMetrics.some((metric) => ["bounds", "scaleFactor", "workArea"].includes(metric)))
      return;
    const currentDisplay = screen.getDisplayMatching(window.getBounds());
    if (currentDisplay.id === display.id)
      sendDisplayMetrics(window, preferences.snapshot().uiScale);
  };
  const handleDisplayTopologyChange = () =>
    sendDisplayMetrics(window, preferences.snapshot().uiScale);
  screen.on("display-added", handleDisplayTopologyChange);
  screen.on("display-removed", handleDisplayTopologyChange);
  screen.on("display-metrics-changed", handleDisplayMetricsChange);
  window.on("maximize", sendMaximizedState);
  window.on("unmaximize", sendMaximizedState);
  window.on("maximize", scheduleWindowState);
  window.on("unmaximize", scheduleWindowState);
  window.on("move", scheduleWindowState);
  window.on("move", () => sendDisplayMetrics(window, preferences.snapshot().uiScale));
  window.on("resize", scheduleWindowState);
  window.on("close", (event) => {
    persistWindowState();
    if (closeAllowed.delete(window.id)) return;
    const state = documentStates.get(window.webContents.id);
    if (!state?.dirty || window.webContents.isDestroyed()) return;
    event.preventDefault();
    if (closePromptActive.has(window.id)) return;
    closePromptActive.add(window.id);
    void confirmUnsavedChanges(window, state.projectName)
      .then((decision) => {
        closePromptActive.delete(window.id);
        if (decision === "save" || decision === "discard") {
          closeAuthorizationPending.add(window.id);
          setTimeout(() => closeAuthorizationPending.delete(window.id), 60_000);
          window.webContents.send("aster:close-requested", decision);
        }
      })
      .catch((error: unknown) => {
        closePromptActive.delete(window.id);
        logger.error("window", "close_prompt_failed", error);
      });
  });
  window.on("closed", () => {
    if (windowStateTimer) clearTimeout(windowStateTimer);
    screen.removeListener("display-added", handleDisplayTopologyChange);
    screen.removeListener("display-removed", handleDisplayTopologyChange);
    screen.removeListener("display-metrics-changed", handleDisplayMetricsChange);
    documentStates.delete(rendererId);
    closeAllowed.delete(window.id);
    closePromptActive.delete(window.id);
    closeAuthorizationPending.delete(window.id);
    if (primaryWindow === window) {
      primaryWindow = undefined;
      activeProjectPath = undefined;
    }
  });
  window.webContents.on("did-finish-load", sendMaximizedState);
  window.webContents.on("did-finish-load", () => {
    logger.info("window", "renderer_loaded", { rendererId: window.webContents.id });
    sendDisplayMetrics(window, preferences.snapshot().uiScale);
    if (pendingProjectOpenRequests.length) notifyProjectOpenAvailable();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const external = new URL(url);
      if (external.protocol === "https:" || external.protocol === "http:") {
        void shell.openExternal(external.toString());
      }
    } catch {
      // Invalid URLs stay denied.
    }
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    const productionEntry = pathToFileURL(join(app.getAppPath(), "dist", "index.html")).toString();
    const allowed = app.isPackaged
      ? url === productionEntry || url.startsWith(`${productionEntry}#`)
      : new URL(url).origin === new URL(DEVELOPMENT_URL).origin;
    if (!allowed) event.preventDefault();
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    logger.error("window", "renderer_process_gone", new Error(details.reason), {
      rendererId: window.webContents.id,
      reason: details.reason,
      exitCode: details.exitCode,
    });
    piAgentHost?.cancelOwner(window.webContents.id);
    fullAccessGrants.revokeOwner(window.webContents.id);
    fullAccessTools.abortOwner(window.webContents.id);
    documentStates.delete(window.webContents.id);
    if (rendererRecoveryDialogOpen || window.isDestroyed()) return;
    rendererRecoveryDialogOpen = true;
    void dialog
      .showMessageBox(window, {
        type: "error",
        title: "Aster renderer stopped",
        message: "The editor renderer stopped unexpectedly.",
        detail:
          "Aster can reload the editor and offer the latest valid autosave. Running exports and AI operations were cancelled.",
        buttons: ["Quit", "Reload and Recover"],
        defaultId: 1,
        cancelId: 0,
        noLink: true,
      })
      .then((result) => {
        rendererRecoveryDialogOpen = false;
        if (result.response === 1) {
          queueProjectOpen({
            ...(activeProjectPath ? { path: activeProjectPath } : {}),
            recoverAutosave: true,
          });
          window.reload();
        } else {
          closeAllowed.add(window.id);
          window.close();
        }
      })
      .catch((error: unknown) => {
        rendererRecoveryDialogOpen = false;
        logger.error("window", "renderer_recovery_prompt_failed", error);
      });
  });
  if (restored?.maximized && !launchWindow) window.maximize();
  if (app.isPackaged) await window.loadFile(join(app.getAppPath(), "dist", "index.html"));
  else await window.loadURL(DEVELOPMENT_URL);
  if (launchWindow) {
    launchWindow.reveal(window, restored?.maximized ?? false);
    launchWindow = undefined;
  }
  logger.debug("window", "created", { rendererId: window.webContents.id });
  return window;
}

app.setName("Aster");
const developmentProfile = developmentProfileDirectory(
  app.getPath("appData"),
  app.isPackaged,
  app.commandLine.hasSwitch("user-data-dir"),
);
if (developmentProfile) {
  mkdirSync(developmentProfile, { recursive: true });
  app.setPath("userData", developmentProfile);
  app.setPath("sessionData", developmentProfile);
}
app.setAppUserModelId("io.github.aster-mograph.aster");
app.commandLine.appendSwitch(startupGpuSwitch(app.getPath("userData")));

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (hasSingleInstanceLock) {
  for (const path of projectPathsFromCommandLine(process.argv))
    queueProjectOpen({ path, recoverAutosave: false });
  app.on("second-instance", (_event, commandLine) => {
    for (const path of projectPathsFromCommandLine(commandLine))
      queueProjectOpen({ path, recoverAutosave: false });
    notifyProjectOpenAvailable();
  });
  app.on("open-file", (event, path) => {
    event.preventDefault();
    for (const project of projectPathsFromCommandLine([path]))
      queueProjectOpen({ path: project, recoverAutosave: false });
  });
} else {
  app.quit();
}

process.on("uncaughtExceptionMonitor", (error) => {
  applicationLogger?.error("application", "uncaught_exception", error);
});
process.on("unhandledRejection", (reason) => {
  applicationLogger?.error("application", "unhandled_rejection", reason);
});

if (hasSingleInstanceLock)
  void app
    .whenReady()
    .then(async () => {
      const logLevel = parseLogLevel(process.env.ASTER_LOG, app.isPackaged ? "info" : "debug");
      const logger = new AsterLogger({
        directory: join(app.getPath("userData"), "logs"),
        level: logLevel,
      });
      applicationLogger = logger;
      await logger.initialize();
      logger.info("application", "started", {
        version: app.getVersion(),
        packaged: app.isPackaged,
        platform: process.platform,
        architecture: process.arch,
        logLevel,
        logFile: logger.filePath,
      });
      const preferences = new AppPreferencesStore(app.getPath("userData"));
      const preferencesStatus = await preferences.initialize();
      appPreferences = preferences;
      if (!pendingProjectOpenRequests.length)
        launchWindow = createLaunchWindow(preferences.snapshot());
      if (preferencesStatus.recoveredBackup) logger.warn("preferences", "backup_recovered");
      if (preferencesStatus.resetInvalid) logger.warn("preferences", "invalid_document_reset");
      if (preferencesStatus.incompatibleFuture)
        logger.warn("preferences", "future_document_preserved");
      const queue = await openDesktopQueue(app.getPath("userData"), logger);
      renderQueueManager = queue.manager;
      const renderMediaSnapshots = queue.snapshots;
      const executable = bridgeExecutable();
      if (!existsSync(executable)) {
        logger.error("application", "bridge_missing", new Error("Desktop bridge was not found"), {
          executable,
        });
        dialog.showErrorBox(
          "Aster could not start",
          `Desktop bridge was not found at ${executable}`,
        );
        app.quit();
        return;
      }
      desktopBridge = new DesktopBridge(executable, app.getPath("userData"), logger, logLevel);
      piAgentHost = new PiAgentHost(
        logger,
        async (ownerId, sessionId, grantId, toolName, argumentsValue) => {
          fullAccessGrants.requireActive(ownerId, grantId);
          const target = describeFullAccessTarget(toolName, argumentsValue);
          logger.warn("agent", "full_access_tool_started", { sessionId, toolName, target });
          try {
            const result = await fullAccessTools.execute(
              ownerId,
              sessionId,
              toolName,
              argumentsValue,
            );
            logger.warn("agent", "full_access_tool_completed", { sessionId, toolName, target });
            return result;
          } catch (error) {
            logger.warn("agent", "full_access_tool_failed", {
              sessionId,
              toolName,
              target,
              error: error instanceof Error ? error.message : String(error),
            });
            throw error;
          }
        },
      );
      Menu.setApplicationMenu(null);
      registerAssetProtocol();
      registerIpc(
        logger,
        preferences,
        renderQueueManager,
        renderMediaSnapshots,
        desktopBridge,
        piAgentHost,
      );
      const previewFfmpeg = app.isPackaged
        ? ffmpegExecutable()
        : (process.env.ASTER_FFMPEG_PATH ??
          join(
            app.getAppPath(),
            "build/ffmpeg",
            process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
          ));
      const previewRuntime = nativeRenderRuntime({
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath,
        packaged: app.isPackaged,
        executable: process.execPath,
        temporaryDirectory: app.getPath("temp"),
        ffmpeg: previewFfmpeg,
      });
      const resolveNativePlugins: ResolvePreviewPlugins = async (references) => {
        if (!desktopBridge) throw new Error("Aster desktop bridge is unavailable");
        return desktopBridge.invoke("prepare_native_preview_plugins", { references });
      };
      if (previewRuntime) {
        nativeQueueHost = new NativeQueueHostFactory({
          temporaryRoot: previewRuntime.temporaryRoot,
          runtime: {
            renderer: previewRuntime.binary,
            compiler: previewRuntime.compiler,
            ffmpeg: previewFfmpeg,
            ffprobe: previewRuntime.ffprobe,
          },
          authorizeMedia: (manifest) =>
            renderMediaSnapshots.authorizeLaunch(
              manifest.id,
              manifest.renderMediaSnapshot ?? EMPTY_RENDER_MEDIA_SNAPSHOT,
              { allowedAssets },
            ),
          resolvePlugins: resolveNativePlugins,
          onError: (error) => logger.error("render_queue", "native_worker_failed", error),
        });
        nativePreviewHost = new NativePreviewHost({
          temporaryRoot: join(app.getPath("temp"), "aster-native-preview"),
          binary: previewRuntime.binary,
          compiler: previewRuntime.compiler,
          ffmpeg: previewFfmpeg,
          ffprobe: previewRuntime.ffprobe,
          trusted: (contents) => contents === primaryWindow?.webContents,
          resolvePlugins: resolveNativePlugins,
          save: async (directory, document, assets) => {
            if (!desktopBridge) throw new Error("Aster desktop bridge is unavailable");
            authorizeProjectMediaExternalPaths(document, { allowedAssets });
            await materializePreviewAssets(directory, document, assets, allowedAssets);
            await desktopBridge.invoke("save_project", { path: directory, project: document });
          },
        });
        nativePreviewHost.registerIpc();
      }
      registerFontAccess(
        () => primaryWindow,
        async (knownGeneration) => {
          if (!desktopBridge) throw new Error("Aster desktop bridge is unavailable");
          return desktopBridge.invoke("list_system_fonts", { knownGeneration });
        },
      );
      registerEditorPermissions(session.defaultSession, () => primaryWindow);
      await renderQueueManager.startScheduler(
        nativeQueueHost ?? {
          launch: async () => {
            throw new Error("Native render queue runtime is unavailable on this platform");
          },
        },
        1,
      );
      await createWindow(logger, preferences);
      automationSettings = new AutomationSettingsController({
        userData: app.getPath("userData"),
        command: app.isPackaged
          ? join(
              process.resourcesPath,
              "bin",
              process.platform === "win32" ? "aster-mcp.exe" : "aster-mcp",
            )
          : process.execPath,
        launchArgs: app.isPackaged
          ? []
          : [join(app.getAppPath(), "dist-electron", "electron", "automation-mcp.js")],
        nodeMode: !app.isPackaged,
        start: (config) => {
          if (!nativeQueueHost) throw new Error("Native rendering unavailable");
          return startAutomationHost({
            ...config,
            window: () => primaryWindow,
            runtime: nativeQueueHost.options.runtime,
            authorize: (path, media) => {
              paths.grantPath(path, media);
            },
          });
        },
      });
      automationSettings.registerIpc(() => primaryWindow);
      await automationSettings.initialize();
      app.on("activate", () => {
        if (!primaryWindow) void createWindow(logger, preferences);
      });
    })
    .catch((error: unknown) => {
      launchWindow?.close();
      applicationLogger?.error("application", "startup_failed", error);
      dialog.showErrorBox(
        "Aster could not start",
        error instanceof Error ? error.message : "Unexpected startup failure",
      );
      app.quit();
    });

app.on("before-quit", () => {
  applicationLogger?.info("application", "stopping");
});

let finalizingApplication = false;
app.on("will-quit", (event) => {
  if (finalizingApplication) return;
  event.preventDefault();
  finalizingApplication = true;
  piAgentHost?.dispose();
  void (async () => {
    await automationSettings?.close();
    await renderQueueManager?.shutdown();
    await nativeQueueHost?.dispose();
    await nativePreviewHost?.dispose();
    await sourceHost.close();
    desktopBridge?.dispose();
    await Promise.all([appPreferences?.flush(), applicationLogger?.flush()]);
  })().finally(() => app.exit(0));
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

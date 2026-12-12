/// <reference lib="dom" />
import { contextBridge, type IpcRendererEvent, ipcRenderer, sharedTexture } from "electron";

// VideoFrames cross the isolated-world boundary through the browser's transferable channel.
// The frame retains its own shared-image reference until the canvas receiver closes it.
if (process.platform !== "linux")
  sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture }, identity: unknown) => {
    const frame = importedSharedTexture.getVideoFrame();
    try {
      if (
        !identity ||
        typeof identity !== "object" ||
        !("id" in identity) ||
        !("request" in identity)
      )
        throw new Error("Invalid preview delivery");
      window.postMessage({ ...identity, channel: "aster-native-preview", frame }, "*", [frame]);
    } catch {
      frame.close();
    } finally {
      importedSharedTexture.release();
    }
  });

async function presentNativeFrame(id: string, time: number, request: number) {
  const result = await ipcRenderer.invoke("aster:native-preview-present", id, time, request);
  if (!result.readback) return result;
  const { readback, ...receipt } = result;
  const { rgba, width, height, generation, source } = readback;
  if (
    !(rgba instanceof Uint8Array) ||
    ![width, height].every((v) => Number.isSafeInteger(v) && v > 0 && v <= 16384) ||
    rgba.byteLength !== width * height * 4 ||
    rgba.byteLength > 64 * 1024 * 1024 ||
    receipt.time !== time ||
    !Number.isSafeInteger(receipt.sequence)
  )
    throw new Error("Invalid native preview readback");
  const frame = new VideoFrame(rgba, {
    format: "RGBA",
    codedWidth: width,
    codedHeight: height,
    timestamp: receipt.sequence,
    colorSpace: { primaries: "bt709", transfer: "iec61966-2-1", matrix: "rgb", fullRange: true },
  });
  try {
    window.postMessage(
      {
        channel: "aster-native-preview",
        id,
        request,
        time,
        sequence: receipt.sequence,
        width,
        height,
        generation,
        source,
        frame,
      },
      "*",
      [frame],
    );
  } catch (error) {
    frame.close();
    throw error;
  }
  return receipt;
}

contextBridge.exposeInMainWorld(
  "asterDesktop",
  Object.freeze({
    samples: Object.freeze({
      inspect: (id: string, request: unknown) => ipcRenderer.invoke("aster:sample", id, request),
      sample: (id: string, request: unknown) => ipcRenderer.invoke("aster:sample", id, request),
      cancel: (id: string) => ipcRenderer.invoke("aster:cancel-sample", id),
    }),
    source: Object.freeze({
      request: (request: unknown) => ipcRenderer.invoke("aster:source-request", request),
      isSource: (root: string) => ipcRenderer.invoke("aster:source-detect", root),
      watch: (root: string | null) => ipcRenderer.invoke("aster:source-watch", root),
      onChanged: (listener: (root: string) => void) => {
        const changed = (_event: IpcRendererEvent, root: string) => listener(root);
        ipcRenderer.on("aster:source-changed", changed);
        return () => ipcRenderer.removeListener("aster:source-changed", changed);
      },
    }),
    nativePreview: Object.freeze({
      available: () => ipcRenderer.invoke("aster:native-preview-available"),
      open: (snapshot: unknown) => ipcRenderer.invoke("aster:native-preview-open", snapshot),
      replace: (id: string, snapshot: unknown) =>
        ipcRenderer.invoke("aster:native-preview-replace", id, snapshot),
      applyChanges: (id: string, update: unknown) =>
        ipcRenderer.invoke("aster:native-preview-changes", id, update),
      query: (id: string, query: unknown) =>
        ipcRenderer.invoke("aster:native-preview-query", id, query),
      present: presentNativeFrame,
      capture: (id: string, generation: number, time: number, format: "png" | "rgba") =>
        ipcRenderer.invoke("aster:native-preview-capture", id, generation, time, format),
      fontGeneration: (id: string) =>
        ipcRenderer.invoke("aster:native-preview-font-generation", id),
      close: (id: string) => ipcRenderer.invoke("aster:native-preview-close", id),
    }),
    invoke: (command: string, args: Record<string, unknown> = {}) =>
      ipcRenderer.invoke("aster:invoke", command, args),
    runAgent: (request: Record<string, unknown>) => ipcRenderer.invoke("aster:agent-run", request),
    respondAgentTool: (response: Record<string, unknown>) =>
      ipcRenderer.invoke("aster:agent-tool-response", response),
    cancelAgent: (sessionId: string) => ipcRenderer.invoke("aster:agent-cancel", sessionId),
    onAgentEvent: (listener: (event: unknown) => void) => {
      const handleAgentEvent = (_event: IpcRendererEvent, value: unknown) => listener(value);
      ipcRenderer.on("aster:agent-event", handleAgentEvent);
      return () => ipcRenderer.removeListener("aster:agent-event", handleAgentEvent);
    },
    activateFullAccess: (request: Record<string, unknown>) =>
      ipcRenderer.invoke("aster:full-access-activate", request),
    revokeFullAccess: (grantId: string) => ipcRenderer.invoke("aster:full-access-revoke", grantId),
    emergencyStopAgent: (sessionId: string, grantId?: string) =>
      ipcRenderer.invoke("aster:agent-emergency-stop", sessionId, grantId),
    open: (options: Record<string, unknown>) => ipcRenderer.invoke("aster:open", options),
    discoverImageSequence: (path: string) =>
      ipcRenderer.invoke("aster:media-sequence-discover", path),
    save: (options: Record<string, unknown>) => ipcRenderer.invoke("aster:save", options),
    convertFileSrc: (path: string) => `aster-asset://local/${encodeURIComponent(path)}`,
    getPreferences: () => ipcRenderer.invoke("aster:preferences-get"),
    getGpuMemoryDevices: () => ipcRenderer.invoke("aster:gpu-memory-devices"),
    fonts: Object.freeze({
      list: () => ipcRenderer.invoke("aster:fonts-list"),
      names: () => ipcRenderer.invoke("aster:font-family-names"),
    }),
    updatePreferences: (preferences: Record<string, unknown>) =>
      ipcRenderer.invoke("aster:preferences-update", preferences),
    migrateLegacyPreferences: (preferences: Record<string, unknown>) =>
      ipcRenderer.invoke("aster:preferences-migrate-legacy", preferences),
    automationSettings: Object.freeze({
      get: () => ipcRenderer.invoke("aster:automation-settings-get"),
      update: (patch: Record<string, unknown>) =>
        ipcRenderer.invoke("aster:automation-settings-update", patch),
      copy: (kind: "token" | "configuration") =>
        ipcRenderer.invoke("aster:automation-settings-copy", kind),
    }),
    automation: Object.freeze({
      onRequest: (listener: (request: unknown) => void) => {
        const handle = (_event: IpcRendererEvent, request: unknown) => listener(request);
        ipcRenderer.on("aster:automation-request", handle);
        return () => ipcRenderer.removeListener("aster:automation-request", handle);
      },
      onCancel: (listener: (clientId: string, discard?: boolean) => void) => {
        const handle = (_event: IpcRendererEvent, clientId: string, discard?: boolean) =>
          listener(clientId, discard);
        ipcRenderer.on("aster:automation-cancel", handle);
        return () => ipcRenderer.removeListener("aster:automation-cancel", handle);
      },
      respond: (response: Record<string, unknown>) =>
        ipcRenderer.invoke("aster:automation-response", response),
    }),
    renderQueue: Object.freeze({
      snapshot: () => ipcRenderer.invoke("aster:render-queue-get"),
      enqueue: (manifest: Record<string, unknown>) =>
        ipcRenderer.invoke("aster:render-queue-enqueue", manifest),
      command: (command: Record<string, unknown>) =>
        ipcRenderer.invoke("aster:render-queue-command", command),
      reveal: (path: string) => ipcRenderer.invoke("aster:render-queue-reveal", path),
      onChanged: (listener: (queue: unknown) => void) => {
        const handleQueue = (_event: IpcRendererEvent, queue: unknown) => listener(queue);
        ipcRenderer.on("aster:render-queue-changed", handleQueue);
        return () => ipcRenderer.removeListener("aster:render-queue-changed", handleQueue);
      },
    }),
    onDisplayMetricsChanged: (listener: (metrics: unknown) => void) => {
      const handleMetrics = (_event: IpcRendererEvent, metrics: unknown) => listener(metrics);
      ipcRenderer.on("aster:display-metrics-changed", handleMetrics);
      return () => ipcRenderer.removeListener("aster:display-metrics-changed", handleMetrics);
    },
    authorizeRecentProject: (path: string) =>
      ipcRenderer.invoke("aster:project-authorize-recent", path),
    rememberProject: (path: string) => ipcRenderer.invoke("aster:project-remember", path),
    forgetActiveProject: () => ipcRenderer.invoke("aster:project-forget-active"),
    takeNextProjectOpen: () => ipcRenderer.invoke("aster:project-open-take"),
    onProjectOpenAvailable: (listener: () => void) => {
      const handleProjectOpen = () => listener();
      ipcRenderer.on("aster:project-open-available", handleProjectOpen);
      return () => ipcRenderer.removeListener("aster:project-open-available", handleProjectOpen);
    },
    documentLifecycle: Object.freeze({
      updateState: (state: Record<string, unknown>) =>
        ipcRenderer.send("aster:document-state", state),
      confirmReplace: (state: Record<string, unknown>) =>
        ipcRenderer.invoke("aster:document-confirm-replace", state),
      confirmClose: () => ipcRenderer.invoke("aster:document-confirm-close"),
      hasStartupAutosave: () => ipcRenderer.invoke("aster:startup-autosave"),
      confirmRecovery: (projectName: string) =>
        ipcRenderer.invoke("aster:document-confirm-recovery", projectName),
      onCloseRequested: (listener: (action: "save" | "discard") => void) => {
        const handleCloseRequested = (_event: IpcRendererEvent, action: "save" | "discard") =>
          listener(action);
        ipcRenderer.on("aster:close-requested", handleCloseRequested);
        return () => ipcRenderer.removeListener("aster:close-requested", handleCloseRequested);
      },
    }),
    exportDiagnostics: () => ipcRenderer.invoke("aster:diagnostics-export"),
    log: (entry: Record<string, unknown>) => ipcRenderer.send("aster:log", entry),
    windowControls: Object.freeze({
      platform: process.platform,
      minimize: () => ipcRenderer.invoke("aster:window-minimize"),
      toggleMaximize: () => ipcRenderer.invoke("aster:window-toggle-maximize"),
      isMaximized: () => ipcRenderer.invoke("aster:window-is-maximized"),
      close: () => ipcRenderer.invoke("aster:window-close"),
      onMaximizedChange: (listener: (maximized: boolean) => void) => {
        const handleMaximizedChange = (_event: IpcRendererEvent, maximized: boolean) => {
          listener(maximized);
        };
        ipcRenderer.on("aster:window-maximized", handleMaximizedChange);
        return () => ipcRenderer.removeListener("aster:window-maximized", handleMaximizedChange);
      },
    }),
  }),
);

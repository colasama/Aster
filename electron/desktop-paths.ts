import {
  BrowserWindow,
  dialog,
  type FileFilter,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from "electron";
import type { DesktopBridge } from "./desktop-bridge.js";
import type { EditorIpc } from "./editor-ipc.js";
import type { AsterLogger } from "./logger.js";
import { discoverDesktopImageSequence } from "./media-import.js";
import { authorizeProjectMediaExternalPaths } from "./project-media-authorization.js";
import { admittedPath, renderPathKey } from "./render-queue-paths.js";

const BRIDGE_COMMANDS = new Set([
  "clear_autosave",
  "install_plugin",
  "link_project_asset",
  "load_plugin_runtime",
  "load_project",
  "pack_project",
  "plugin_registry_catalog",
  "plugin_status",
  "poll_plugin_hot_reload",
  "recovery_candidate",
  "renderer_capabilities",
  "save_autosave",
  "save_project",
  "save_render_frame",
  "set_plugin_enabled",
  "set_plugin_hot_reload",
  "set_plugin_safe_mode",
  "unpack_project",
  "validate_project_fonts",
]);
const COMMAND_PATH_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  clear_autosave: ["path"],
  install_plugin: ["source"],
  link_project_asset: ["bundle", "source"],
  load_project: ["path"],
  pack_project: ["bundle", "destination"],
  recovery_candidate: ["path"],
  save_autosave: ["path"],
  save_project: ["path"],
  save_render_frame: ["directory"],
  unpack_project: ["archive", "parent"],
};

function filters(value: unknown): FileFilter[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result = value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const candidate = entry as { name?: unknown; extensions?: unknown };
    if (typeof candidate.name !== "string" || !Array.isArray(candidate.extensions)) return [];
    const extensions = candidate.extensions.filter(
      (extension): extension is string => typeof extension === "string",
    );
    return extensions.length > 0 ? [{ name: candidate.name, extensions }] : [];
  });
  return result.length > 0 ? result : undefined;
}

export class DesktopPaths {
  readonly grantedPaths = new Set<string>();
  readonly allowedAssets = new Map<string, string>();
  grantPath(path: string, media = false) {
    const key = renderPathKey(path);
    this.grantedPaths.add(key);
    if (media) this.allowedAssets.set(key, admittedPath(path));
  }
  assertGrantedCommandPaths(command: string, args: Record<string, unknown>): void {
    for (const argumentName of COMMAND_PATH_ARGUMENTS[command] ?? []) {
      const value = args[argumentName];
      if (typeof value !== "string" || !this.grantedPaths.has(renderPathKey(value))) {
        throw new Error(`Desktop command path \`${argumentName}\` was not selected by the user`);
      }
    }
  }

  collectAssetPaths(value: unknown): void {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const entry of value) this.collectAssetPaths(entry);
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      if (key === "resolvedPath" && typeof entry === "string") {
        this.allowedAssets.set(renderPathKey(entry), admittedPath(entry));
      } else {
        this.collectAssetPaths(entry);
      }
    }
  }

  register(
    editor: EditorIpc,
    desktopBridge: DesktopBridge,
    logger: AsterLogger,
    recordRecentProject: (path: string) => Promise<unknown>,
  ) {
    const { grantedPaths, allowedAssets } = this;
    editor.handle("aster:invoke", async (_event, command: unknown, args: unknown) => {
      try {
        if (typeof command !== "string" || !BRIDGE_COMMANDS.has(command)) {
          throw new Error("Unsupported Aster desktop command");
        }
        if (!args || typeof args !== "object" || Array.isArray(args)) {
          throw new Error("Desktop command arguments must be an object");
        }
        const commandArgs = args as Record<string, unknown>;
        this.assertGrantedCommandPaths(command, commandArgs);
        if (command === "save_project" || command === "save_autosave")
          authorizeProjectMediaExternalPaths(commandArgs.project, { allowedAssets });
        const result = await desktopBridge.invoke(command, commandArgs);
        if (command === "unpack_project" && typeof result === "string") this.grantPath(result);
        this.collectAssetPaths(result);
        if (
          (command === "load_project" || command === "save_project") &&
          typeof commandArgs.path === "string"
        )
          await recordRecentProject(commandArgs.path);
        else if (command === "unpack_project" && typeof result === "string")
          await recordRecentProject(result);
        return result;
      } catch (error) {
        logger.warn("ipc", "bridge_request_rejected", {
          command: typeof command === "string" ? command : "invalid",
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    });

    editor.handle("aster:open", async (_event, value: unknown) => {
      const input = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
      const options: OpenDialogOptions = {
        title: typeof input.title === "string" ? input.title : undefined,
        filters: filters(input.filters),
        properties: [input.directory === true ? "openDirectory" : "openFile"],
      };
      // macOS hides the New Folder button unless canCreateDirectories is set; folder pickers
      // double as destination pickers (unpack parent, project save folder), so creation is needed.
      if (input.directory === true) options.properties?.push("createDirectory");
      if (input.multiple === true) options.properties?.push("multiSelections");
      const window = BrowserWindow.getFocusedWindow();
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      logger.debug("dialog", "open_completed", {
        cancelled: result.canceled,
        directory: input.directory === true,
        selectedCount: result.filePaths.length,
      });
      if (result.canceled) return null;
      for (const path of result.filePaths) {
        this.grantPath(path, input.directory !== true);
      }
      return input.multiple === true ? result.filePaths : (result.filePaths[0] ?? null);
    });

    editor.handle("aster:media-sequence-discover", async (_event, value: unknown) => {
      if (typeof value !== "string" || !grantedPaths.has(renderPathKey(value)))
        throw new Error("Image sequence seed was not selected by the user");
      const files = await discoverDesktopImageSequence(value);
      for (const file of files)
        allowedAssets.set(renderPathKey(file.path), admittedPath(file.path));
      return files;
    });

    editor.handle("aster:save", async (_event, value: unknown) => {
      const input = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
      const options: SaveDialogOptions = {
        title: typeof input.title === "string" ? input.title : undefined,
        defaultPath: typeof input.defaultPath === "string" ? input.defaultPath : undefined,
        filters: filters(input.filters),
      };
      const window = BrowserWindow.getFocusedWindow();
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options);
      logger.debug("dialog", "save_completed", { cancelled: result.canceled });
      if (!result.canceled && result.filePath) this.grantPath(result.filePath);
      return result.canceled ? null : (result.filePath ?? null);
    });
  }
}

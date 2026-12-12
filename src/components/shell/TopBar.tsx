import {
  Box,
  Circle,
  Hand,
  MousePointer2,
  PenTool,
  Play,
  Redo2,
  RotateCcw,
  Search,
  Square,
  Type,
  Undo2,
} from "lucide-react";
import {
  type ComponentType,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { effects } from "../../../plugins";
import { evaluateAnimatable } from "../../core/animation/timeline";
import { getProperty } from "../../core/editing/operations";
import { createLayerForComposition } from "../../core/layers/layer-factory";
import { importMediaLayer } from "../../core/media/assets";
import { createGltfLayerFromFile } from "../../core/media/gltf";
import { createDemoProject } from "../../core/project/demo-project";
import { planPrecomposition } from "../../core/project/precomposition";
import {
  activeComposition,
  createBlankComposition,
  createBlankProject,
} from "../../core/project/project";
import { createParticleLayerForComposition } from "../../core/scene/bundled-particle";
import { createId, type LayerKind, type Project } from "../../core/types";
import { exportDiagnostics } from "../../desktop/api";
import {
  clearCurrentProjectPath,
  clearRecoverySnapshot,
  currentProjectPath,
  packCurrentProject,
  pickPackedProject,
  pickProjectFile,
  readRecoverySnapshotForCurrentProject,
} from "../../desktop/project-file";
import { useDocumentLifecycle } from "../../desktop/use-document-lifecycle";
import { createEffect } from "../../effects/registry";
import { reportUiError } from "../../errors/report-ui-error";
import type { PlainMessageKey, Translate } from "../../i18n/core";
import { useI18n } from "../../i18n/react";
import { mediaImportRuntime } from "../../importers/media-import-runtime";
import type { RenderQueueOutputKind } from "../../render-queue/render-job-builder";
import { useEditor } from "../../state/editor-store";
import {
  duplicateSelectedLayers,
  removeSelectedLayersOperations,
} from "../../state/layer-commands";
import { isEditableShortcutTarget, isEditorShortcutBlocked } from "../../ui/keyboard-shortcuts";
import { useWorkspaceController } from "../../workspace/workspace-controller";
import { RenderJobDialog } from "../render-queue/RenderJobDialog";
import type { WorkspaceDialogKind } from "../settings/WorkspaceDialog";
import { VIEWPORT_ZOOM_COMMAND } from "../viewport/use-viewport-navigation";
import { AppMenuBar } from "./AppMenuBar";
import { CommandPalette } from "./CommandPalette";
import { SourceEditor } from "./SourceEditor";
import { type ProjectEntry, StartDialog } from "./StartDialog";
import type { MenuItemId } from "./topbar-menu";
import {
  renderTopBarToast,
  type TopBarToastActions,
  toastError,
  toastMessage,
  useTopBarToast,
} from "./topbar-toast";
import { WindowControls } from "./WindowControls";

const WorkspaceDialog = lazy(() =>
  import("../settings/WorkspaceDialog").then((module) => ({ default: module.WorkspaceDialog })),
);

interface ToolDefinition {
  id: string;
  icon: ComponentType<{ size?: number }>;
  labelKey: PlainMessageKey;
}

/** Menu commands that act on the layer selection and explain themselves when it is empty. */
const LAYER_SELECTION_COMMANDS: readonly MenuItemId[] = [
  "duplicate",
  "delete",
  "precompose",
  "glow",
  "blur",
  "colorMatrix",
  "looks",
  "addKeyframe",
  "easyEase",
];

const tools: ToolDefinition[] = [
  { id: "select", icon: MousePointer2, labelKey: "topbar.tool.select" },
  { id: "hand", icon: Hand, labelKey: "topbar.tool.hand" },
  { id: "rotate", icon: RotateCcw, labelKey: "topbar.tool.rotate" },
  { id: "shape", icon: Square, labelKey: "topbar.tool.rectangle" },
  { id: "ellipse", icon: Circle, labelKey: "topbar.tool.ellipse" },
  { id: "pen", icon: PenTool, labelKey: "topbar.tool.pen" },
  { id: "text", icon: Type, labelKey: "topbar.tool.text" },
  { id: "3d", icon: Box, labelKey: "topbar.tool.gizmo3d" },
];

export function TopBar() {
  const { state, dispatch } = useEditor();
  const { t } = useI18n();
  const workspaceController = useWorkspaceController();
  const showTimelineMode = useCallback(
    (mode: "timeline" | "graph") => {
      dispatch({ type: "setBottomMode", mode });
      workspaceController?.setPanelVisible(mode, true);
    },
    [dispatch, workspaceController],
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [renderDialog, setRenderDialog] = useState<{ outputKind?: RenderQueueOutputKind }>();
  const [workspaceDialog, setWorkspaceDialog] = useState<WorkspaceDialogKind>();
  const toast = useTopBarToast();
  const toastActions = useMemo<TopBarToastActions>(
    () => ({ beginRequest: toast.beginRequest, show: toast.show }),
    [toast.beginRequest, toast.show],
  );
  const meshInputRef = useRef<HTMLInputElement>(null);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const closeRender = useCallback(() => setRenderDialog(undefined), []);
  const lifecycle = useDocumentLifecycle(state, dispatch);
  const saveWithToast = useCallback(
    async (chooseDirectory = false, requestToken = toastActions.beginRequest()) => {
      try {
        const path = await lifecycle.save(chooseDirectory);
        if (!path) return false;
        toastActions.show(
          toastMessage("topbar.toast.saved", { name: path.split(/[\\/]/).pop() || path }),
          requestToken,
        );
        return true;
      } catch (error) {
        reportUiError(t, "projectSave", error, {
          scope: { area: "project", projectId: state.project.id },
        });
        toastActions.show(toastError("projectSave"), requestToken);
        return false;
      }
    },
    [lifecycle.save, state.project.id, t, toastActions],
  );
  const commands = useMemo(
    () => [
      {
        label: t("topbar.command.save"),
        action: () => void saveWithToast(),
      },
      {
        label: t("topbar.command.graph"),
        action: () => showTimelineMode("graph"),
      },
      {
        label: t("topbar.command.ai"),
        action: () => workspaceController?.setPanelVisible("ai", true),
      },
      {
        label: t("topbar.command.fit"),
        action: () => dispatch({ type: "fitViewport" }),
      },
      {
        label: state.playing ? t("topbar.command.pause") : t("topbar.command.play"),
        action: () => dispatch({ type: "setPlaying", playing: !state.playing }),
      },
      { label: t("topbar.command.render"), action: () => setRenderDialog({}) },
    ],
    [dispatch, saveWithToast, showTimelineMode, state.playing, t, workspaceController],
  );
  const menuAction = useRef<(item: MenuItemId) => void>(() => undefined);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (isEditorShortcutBlocked(event)) return;
      const isEditing = isEditableShortcutTarget(event.target);
      const command = (event.ctrlKey || event.metaKey) && !event.altKey;
      const key = event.key.toLowerCase();
      if (command && key === "k") {
        event.preventDefault();
        setPaletteOpen(true);
      } else if (command && key === "s") {
        event.preventDefault();
        void saveWithToast(event.shiftKey);
      } else if (command && !event.shiftKey && key === "o") {
        event.preventDefault();
        menuAction.current("open");
      } else if (command && !event.shiftKey && !isEditing && (key === "d" || key === "a")) {
        event.preventDefault();
        menuAction.current(key === "d" ? "duplicate" : "selectAll");
      } else if (event.key === "Escape") {
        closePalette();
        closeRender();
        setWorkspaceDialog(undefined);
      } else if (!isEditing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const tool = {
          v: "select",
          h: "hand",
          w: "rotate",
          q: "shape",
          g: "pen",
          t: "text",
        }[event.key.toLowerCase()] as typeof state.activeTool | undefined;
        if (tool) dispatch({ type: "setActiveTool", tool });
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [closePalette, closeRender, dispatch, saveWithToast]);
  const chooseProject = async (entry: ProjectEntry) => {
    const token = toastActions.beginRequest();
    try {
      if (typeof entry === "object") {
        if ((await lifecycle.openRecent(entry.recent)) === false)
          toastActions.show(toastError("projectOpen"), token);
        return;
      }
      if (entry === "newProject" || entry === "demo") {
        if (
          entry === "demo" &&
          !state.loadRevision &&
          !state.projectRevision &&
          !lifecycle.dirty &&
          !currentProjectPath()
        ) {
          lifecycle.setStartOpen(false);
          return;
        }
        if (!(await lifecycle.guardReplacement())) return;
        await clearRecoverySnapshot();
        clearCurrentProjectPath();
        const project = entry === "demo" ? createDemoProject() : createBlankProject();
        dispatch({ type: "loadProject", project, markSaved: true });
        return;
      }
      const packed = entry === "openPacked";
      const pick = packed ? pickPackedProject : pickProjectFile;
      const selected = await pick(lifecycle.guardReplacement);
      if (!selected) return;
      dispatch({ type: "loadProject", project: selected.project, markSaved: true });
      await lifecycle.refreshPreferences();
      toastActions.show(
        toastMessage(packed ? "topbar.toast.unpacked" : "topbar.toast.opened", {
          name: selected.name,
        }),
        token,
      );
    } catch (error) {
      const code = entry === "openPacked" ? "projectPackedOpen" : "projectOpen";
      reportUiError(t, code, error, { scope: { area: "project" } });
      toastActions.show(toastError(code), token);
    }
  };
  const handleMenuItem = (item: MenuItemId) => {
    const composition = activeComposition(state.project);
    const selectedLayer = composition.layers.find((layer) => layer.id === state.selection[0]);
    if (!selectedLayer && LAYER_SELECTION_COMMANDS.includes(item)) {
      toastActions.show(toastMessage("topbar.toast.selectLayerFirst"));
      return;
    }
    const layerTypes: Partial<Record<MenuItemId, LayerKind>> = {
      newText: "text",
      newShape: "shape",
      newSolid: "solid",
      newNull: "null",
      newAudio: "audio",
      newMesh: "mesh",
      newCamera: "camera",
      newLight: "light",
      newParticles: "generator",
    };
    const effectTypes: Partial<Record<MenuItemId, string>> = effects.menu;
    if (item === "newProject" || item === "open" || item === "openPacked") void chooseProject(item);
    else if (item === "recoverAutosave") {
      const requestToken = toastActions.beginRequest();
      void lifecycle
        .guardReplacement()
        .then((confirmed) => (confirmed ? readRecoverySnapshotForCurrentProject() : null))
        .then((recovery) => {
          if (recovery) {
            dispatch({ type: "loadProject", project: recovery, markSaved: false });
            toastActions.show(toastMessage("topbar.toast.recovered"), requestToken);
          } else if (recovery === undefined)
            toastActions.show(toastMessage("topbar.toast.noRecovery"), requestToken);
        })
        .catch((error: unknown) => {
          reportUiError(t, "projectRecovery", error, {
            scope: { area: "project", projectId: state.project.id },
          });
          toastActions.show(toastError("projectRecovery"), requestToken);
        });
    } else if (item === "saveProject" || item === "saveAs") void saveWithToast(item === "saveAs");
    else if (item === "packProject")
      void packProject(state.project, lifecycle.save, toastActions, t);
    else if (item === "undo") dispatch({ type: "undo" });
    else if (item === "redo") dispatch({ type: "redo" });
    else if (item === "duplicate") {
      const duplicates = duplicateSelectedLayers(state.project, state.selection, (name) =>
        t("topbar.toast.copySuffix", { name }),
      );
      dispatch({
        type: "operation",
        operations: duplicates.map((layer) => ({ type: "addLayer" as const, layer })),
        select: duplicates.map((layer) => layer.id),
      });
    } else if (item === "delete") {
      const operations = removeSelectedLayersOperations(state.project, state.selection);
      if (operations) dispatch({ type: "operation", operations, select: [] });
    } else if (item === "selectAll") {
      dispatch({ type: "select", ids: composition.layers.map((layer) => layer.id) });
    } else if (item === "newComposition") {
      const next = createBlankComposition(
        t("topbar.toast.compositionName", { number: state.project.compositions.length + 1 }),
      );
      dispatch({
        type: "operation",
        operations: [{ type: "addComposition", composition: next, activate: true }],
        select: [],
      });
    } else if (item === "precompose" && state.selection.length > 0) {
      const plan = planPrecomposition(state.project, state.selection);
      if (!plan) {
        toastActions.show(toastMessage("topbar.error.precomposeSelection"));
        return;
      }
      dispatch({
        type: "operation",
        operations: [{ type: "precomposeLayers", ...plan }],
        select: [plan.wrapper.id],
      });
      toastActions.show(
        toastMessage("topbar.toast.created", { name: plan.nestedComposition.name }),
      );
    } else if (item === "importImage" || item === "importVideo" || item === "importAudio") {
      const kind = item === "importImage" ? "image" : item === "importVideo" ? "video" : "audio";
      const requestToken = toastActions.beginRequest();
      void importMediaLayer(kind, composition, state.currentTime)
        .then((imported) => {
          if (!imported) return;
          const existing = state.project.sources.find(
            (source) => source.contentIdentity === imported.source.contentIdentity,
          );
          const source = existing ?? imported.source;
          if (existing) mediaImportRuntime.move(imported.source.id, existing.id);
          const layer = { ...imported.layer, sourceId: source.id };
          dispatch({
            type: "operation",
            operations: [
              ...(!existing ? ([{ type: "addSource", source }] as const) : []),
              { type: "addLayer", layer },
            ],
            select: [layer.id],
          });
          toastActions.show(
            toastMessage("topbar.toast.imported", { name: source.name }),
            requestToken,
          );
        })
        .catch((error: unknown) => {
          reportUiError(t, "mediaImport", error, {
            scope: {
              area: "composition",
              projectId: state.project.id,
              compositionId: composition.id,
            },
          });
          toastActions.show(toastError("mediaImport"), requestToken);
        });
    } else if (item === "importMesh") {
      meshInputRef.current?.click();
    } else if (layerTypes[item]) {
      const kind = layerTypes[item];
      const layer =
        kind === "generator"
          ? createParticleLayerForComposition(composition, state.currentTime)
          : createLayerForComposition(kind, composition, state.currentTime);
      dispatch({
        type: "operation",
        operations: [{ type: "addLayer", layer }],
        select: [layer.id],
      });
    } else if (effectTypes[item] && selectedLayer) {
      dispatch({
        type: "operation",
        operations: [
          { type: "addEffect", layerId: selectedLayer.id, effect: createEffect(effectTypes[item]) },
        ],
      });
    } else if (item === "addKeyframe" && selectedLayer) {
      dispatch({
        type: "operation",
        operations: [
          {
            type: "addKeyframe",
            layerId: selectedLayer.id,
            path: "opacity",
            keyframe: {
              id: createId(),
              time: state.currentTime,
              value: evaluateAnimatable(getProperty(selectedLayer, "opacity"), state.currentTime),
              interpolation: "bezier",
              easing: [0.16, 1, 0.3, 1],
            },
          },
        ],
      });
    } else if (item === "graphEditor") showTimelineMode("graph");
    else if (item === "easyEase" && selectedLayer) {
      dispatch({
        type: "operation",
        operations: [{ type: "easeLayer", layerId: selectedLayer.id }],
      });
      toastActions.show(toastMessage("topbar.toast.easyEase", { name: selectedLayer.name }));
    } else if (item === "expressionEditor") setWorkspaceDialog("expression");
    else if (item === "preferences") setWorkspaceDialog("preferences");
    else if (item === "compositionSettings") setWorkspaceDialog("composition");
    else if (item === "keyboardShortcuts") setWorkspaceDialog("shortcuts");
    else if (item === "about") setWorkspaceDialog("about");
    else if (item === "plugins") setWorkspaceDialog("plugins");
    else if (item === "fitComposition") dispatch({ type: "fitViewport" });
    else if (item === "zoomIn")
      window.dispatchEvent(new CustomEvent(VIEWPORT_ZOOM_COMMAND, { detail: 1, cancelable: true }));
    else if (item === "zoomOut")
      window.dispatchEvent(
        new CustomEvent(VIEWPORT_ZOOM_COMMAND, { detail: -1, cancelable: true }),
      );
    else if (item === "renderQueue") setRenderDialog({});
    else if (item === "exportFrame") setRenderDialog({ outputKind: "still" });
    else if (item === "commandPalette") setPaletteOpen(true);
    else if (item === "toggleGuides") dispatch({ type: "toggleView", view: "guides" });
    else if (item === "gpuDiagnostics") workspaceController?.setPanelVisible("profiler", true);
    else if (item === "exportDiagnostics") {
      const requestToken = toastActions.beginRequest();
      void exportDiagnostics()
        .then((path) => {
          if (path)
            toastActions.show(
              toastMessage("topbar.toast.diagnosticsExported", {
                name: path.split(/[\\/]/).pop() || path,
              }),
              requestToken,
            );
        })
        .catch((error: unknown) => {
          reportUiError(t, "diagnosticsExport", error, { scope: { area: "application" } });
          toastActions.show(toastError("diagnosticsExport"), requestToken);
        });
    }
  };
  menuAction.current = handleMenuItem;
  return (
    <>
      <input
        accept=".gltf,.glb,model/gltf+json,model/gltf-binary"
        aria-label={t("topbar.a11y.importMesh")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          const requestToken = toastActions.beginRequest();
          void createGltfLayerFromFile(file, activeComposition(state.project), state.currentTime)
            .then((layer) => {
              dispatch({
                type: "operation",
                operations: [{ type: "addLayer", layer }],
                select: [layer.id],
              });
              toastActions.show(
                toastMessage("topbar.toast.imported", { name: layer.name }),
                requestToken,
              );
            })
            .catch((error: unknown) => {
              reportUiError(t, "meshImport", error, {
                scope: {
                  area: "asset",
                  projectId: state.project.id,
                  compositionId: activeComposition(state.project).id,
                  assetName: file.name,
                },
              });
              toastActions.show(toastError("meshImport"), requestToken);
            });
        }}
        ref={meshInputRef}
        style={{ display: "none" }}
        type="file"
      />
      <div className="title-bar">
        <button
          type="button"
          className="brand-mark"
          title={t("start.title")}
          aria-label={t("start.title")}
          onClick={() => {
            if (state.playing) dispatch({ type: "setPlaying", playing: false });
            void lifecycle.refreshPreferences();
            lifecycle.setStartOpen(true);
          }}
        >
          <img alt="" width="26" height="26" src="./aster-mark.png" />
        </button>
        <AppMenuBar
          onAction={handleMenuItem}
          recentProjects={lifecycle.recentProjects}
          onOpenRecent={(recent) => void chooseProject({ recent })}
        />
        <button
          className="document-title command-hint"
          aria-label={t("topbar.command.placeholder")}
          title={t("topbar.command.placeholder")}
          onClick={() => setPaletteOpen(true)}
          type="button"
        >
          <Search size={14} />
          <span className="document-name">
            {lifecycle.dirty && (
              <span
                className="unsaved-dot"
                title={
                  state.autosave.at
                    ? t("topbar.autosave.savedAt", {
                        time: new Date(state.autosave.at).toLocaleTimeString(),
                      })
                    : undefined
                }
              />
            )}{" "}
            {state.project.name}
          </span>
          {/* Routine recovery snapshots stay silent; only a failure needs attention. */}
          {state.autosave.status === "error" && (
            <small className="autosave-state error">{t("topbar.autosave.error")}</small>
          )}
          <kbd>Ctrl / ⌘ K</kbd>
        </button>
        <div className="title-actions" />
        <WindowControls />
      </div>
      <div className="tool-bar">
        <div className="tool-group">
          {tools.map(({ id, icon: Icon, labelKey }) => (
            <button
              aria-pressed={state.activeTool === id}
              className={state.activeTool === id ? "active" : ""}
              key={id}
              onClick={() =>
                dispatch({ type: "setActiveTool", tool: id as typeof state.activeTool })
              }
              title={t(labelKey)}
              type="button"
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        <div className="tool-divider" />
        <div className="tool-group">
          <button
            disabled={!state.history.past.length}
            onClick={() => dispatch({ type: "undo" })}
            title={t("topbar.item.undo")}
            type="button"
          >
            <Undo2 size={16} />
          </button>
          <button
            disabled={!state.history.future.length}
            onClick={() => dispatch({ type: "redo" })}
            title={t("topbar.item.redo")}
            type="button"
          >
            <Redo2 size={16} />
          </button>
        </div>
        <div className="toolbar-right">
          <SourceEditor />
          <button className="render-button" onClick={() => setRenderDialog({})} type="button">
            <Play fill="currentColor" size={13} /> {t("topbar.toolbar.render")}
          </button>
        </div>
      </div>
      {lifecycle.startOpen && (
        <StartDialog
          recentProjects={lifecycle.recentProjects}
          onChoose={chooseProject}
          onClose={() => lifecycle.setStartOpen(false)}
        />
      )}
      {paletteOpen && <CommandPalette commands={commands} onClose={closePalette} />}
      {renderDialog && (
        <RenderJobDialog
          initialOutputKind={renderDialog.outputKind}
          onClose={closeRender}
          onQueued={() => toastActions.show(toastMessage("renderQueue.enqueued"))}
        />
      )}
      {workspaceDialog && (
        <Suspense fallback={null}>
          <WorkspaceDialog kind={workspaceDialog} onClose={() => setWorkspaceDialog(undefined)} />
        </Suspense>
      )}
      {toast.toast && (
        <div className="app-toast">{renderTopBarToast(t, toast.toast.descriptor)}</div>
      )}
    </>
  );
}

async function packProject(
  project: Project,
  saveProject: () => Promise<string | undefined>,
  toast: TopBarToastActions,
  t: Translate,
): Promise<void> {
  const requestToken = toast.beginRequest();
  try {
    const saved = await saveProject();
    const path = saved ? await packCurrentProject(project.name) : undefined;
    if (path)
      toast.show(
        toastMessage("topbar.toast.packed", { name: path.split(/[\\/]/).pop() || path }),
        requestToken,
      );
  } catch (error) {
    reportUiError(t, "projectPack", error, {
      scope: { area: "project", projectId: project.id },
    });
    toast.show(toastError("projectPack"), requestToken);
  }
}

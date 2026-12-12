import {
  createContext,
  type Dispatch,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { recordCommandMarker, recordOperations } from "../core/editing/command-log";
import { applyOperations, type Operation } from "../core/editing/operations";
import { createDemoProject } from "../core/project/demo-project";
import { activeComposition } from "../core/project/project";
import {
  type AntiAliasingMode,
  DEFAULT_ANTI_ALIASING,
  normalizeAntiAliasing,
} from "../core/rendering/anti-aliasing";
import {
  DEFAULT_FRAME_CACHE_BUDGET_MB,
  normalizeFrameCacheBudget,
} from "../core/rendering/frame-cache-policy";
import { type GpuMemoryBudgetMb, isGpuMemoryBudget } from "../core/rendering/gpu-memory-policy";
import { previewFrameCache } from "../core/rendering/preview-frame-cache";
import type { Id, Project, RendererMetrics } from "../core/types";
import { isDesktopRuntime, migrateLegacyPreferences } from "../desktop/api";
import { APP_PREFERENCES_CHANGED_EVENT, type UserPreferencePatch } from "../desktop/preferences";
import { storeRecoverySnapshot } from "../desktop/project-file";
import { applyThemeColors, persistThemeColors, readThemeColors } from "../ui/theme-dom";
import {
  DEFAULT_VIEWPORT_ZOOM,
  normalizeViewportNavigationMode,
  normalizeViewportZoom,
  type ViewportNavigationMode,
  type ViewportZoomMode,
} from "../ui/viewport-zoom";

export interface EditorState {
  project: Project;
  /** The immutable document at gesture start. Previews never enter undo history. */
  previewBase?: Project;
  /** Earlier revision with identical committed content while previewing or navigating. */
  contentRevision?: number;
  /** Monotonic live-editor revision used to reject stale agent workspaces. */
  projectRevision: number;
  /** Increments whenever a document replaces the open project. */
  loadRevision: number;
  /** Revision written to the primary project file, or null for an untitled/recovered document. */
  savedProjectRevision: number | null;
  autosave: {
    status: "idle" | "saving" | "saved" | "error";
    revision?: number;
    at?: string;
  };
  selection: Id[];
  selectedKeyframes: Id[];
  currentTime: number;
  /** Changes only for explicit seeks, never for playback acknowledgements. */
  seekRevision?: number;
  scrubId?: string;
  playing: boolean;
  viewportZoom: number;
  viewportZoomMode: ViewportZoomMode;
  viewportNavigationMode: ViewportNavigationMode;
  viewportFitRevision: number;
  previewQuality: 1 | 0.5 | 0.25;
  antiAliasing: AntiAliasingMode;
  gpuMemoryBudgetMb: GpuMemoryBudgetMb;
  /** Per-composition playhead and layer selection, restored when a composition is reopened. */
  compositionViews: Record<Id, CompositionViewState>;
  bottomMode: "timeline" | "graph";
  activeTool: "select" | "hand" | "rotate" | "shape" | "ellipse" | "pen" | "text" | "3d";
  showGrid: boolean;
  showGuides: boolean;
  showOrigin: boolean;
  showLayerControls: boolean;
  history: { past: Project[]; future: Project[]; operations?: Operation[] };
  metrics: RendererMetrics;
  auditLog: Array<{
    id: Id;
    at: string;
    source: "ai" | "user";
    summary: string;
    operationTypes: string[];
  }>;
}

export interface CompositionViewState {
  readonly time: number;
  readonly selection: readonly Id[];
}

export type EditorAction =
  | {
      type: "operation";
      operations: Operation[];
      select?: Id[];
      historyBase?: Project;
      metadata?: { source: "ai" | "user"; summary: string };
    }
  | { type: "previewOperation"; operations: Operation[]; base?: Project }
  | { type: "cancelPreview"; base?: Project }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "select"; ids: Id[] }
  | { type: "selectKeyframes"; ids: Id[] }
  | { type: "setTime"; time: number; scrubId?: string }
  | { type: "endScrub"; id: string }
  | { type: "setPlaybackTime"; time: number }
  | { type: "setPlaying"; playing: boolean }
  | { type: "setViewportZoom"; zoom: number }
  | { type: "fitViewport"; mode?: "fit" | "fit100" }
  | { type: "setPreviewQuality"; quality: EditorState["previewQuality"] }
  | { type: "setGpuMemoryBudget"; budget: EditorState["gpuMemoryBudgetMb"] }
  | { type: "setAntiAliasing"; mode: AntiAliasingMode }
  | { type: "setViewportNavigationMode"; mode: ViewportNavigationMode }
  | { type: "setBottomMode"; mode: EditorState["bottomMode"] }
  | { type: "setActiveTool"; tool: EditorState["activeTool"] }
  | { type: "toggleView"; view: "grid" | "guides" | "origin" | "layerControls" }
  | { type: "setMetrics"; metrics: RendererMetrics }
  | { type: "setActiveComposition"; compositionId: Id }
  | { type: "refreshSource"; project: Project }
  | { type: "loadProject"; project: Project; markSaved?: boolean }
  | { type: "markSaved"; projectId: Id; revision: number }
  | { type: "autosaveStarted"; projectId: Id; revision: number }
  | { type: "autosaveCompleted"; projectId: Id; revision: number; at: string }
  | { type: "autosaveFailed"; projectId: Id; revision: number };

const initialMetrics: RendererMetrics = {
  fps: 0,
  frameMs: 0,
  cpuMs: 0,
  drawCalls: 0,
  passCount: 0,
  dirtyNodes: 0,
  cacheHitRate: 0,
  estimatedVramMb: 0,
  transientTextureCount: 0,
};

export function createInitialState(): EditorState {
  const project = createDemoProject();
  return {
    selection: [],
    selectedKeyframes: [],
    project,
    projectRevision: 0,
    loadRevision: 0,
    savedProjectRevision: 0,
    autosave: { status: "idle" },
    currentTime: 0,
    playing: false,
    viewportZoom: DEFAULT_VIEWPORT_ZOOM,
    viewportZoomMode: "fit",
    viewportFitRevision: 0,
    previewQuality: 1,
    antiAliasing: readAntiAliasing(),
    viewportNavigationMode: readViewportNavigationMode(),
    gpuMemoryBudgetMb: readGpuMemoryBudget(),
    compositionViews: {},
    bottomMode: "timeline",
    activeTool: "select",
    showGrid: false,
    showGuides: false,
    showOrigin: false,
    showLayerControls: true,
    history: { past: [], future: [] },
    metrics: initialMetrics,
    auditLog: [],
  };
}

// A render revision advances even when the persisted content hasn't changed. Keep
// in-flight saves of that content valid if the pointer moves or a gesture is cancelled.
function transientRevision(state: EditorState) {
  const projectRevision = state.projectRevision + 1;
  return {
    projectRevision,
    contentRevision: state.contentRevision ?? state.projectRevision,
    savedProjectRevision: isProjectDirty(state) ? state.savedProjectRevision : projectRevision,
  };
}

function cancelPreview(state: EditorState): EditorState {
  if (!state.previewBase) return state;
  return {
    ...state,
    ...transientRevision(state),
    project: state.previewBase,
    previewBase: undefined,
  };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "operation": {
      const base = state.previewBase ?? state.project;
      if (action.historyBase && action.historyBase !== base) return state;
      const project = applyOperations(base, action.operations);
      const entry = recordOperations(project, action.operations, action.metadata);
      return {
        ...state,
        project,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: state.projectRevision + 1,
        autosave: { status: "idle" },
        selection: action.select ?? state.selection,
        ...(project.activeCompositionId !== state.project.activeCompositionId
          ? enterComposition(state, project, action.select)
          : {}),
        history: {
          operations: action.operations,
          past: [...state.history.past.slice(-99), base],
          future: [],
        },
        auditLog:
          action.metadata?.source === "ai" ? [...state.auditLog.slice(-99), entry] : state.auditLog,
      };
    }
    case "previewOperation": {
      const base = state.previewBase ?? state.project;
      if (action.base && action.base !== base) return state;
      return {
        ...state,
        ...transientRevision(state),
        previewBase: base,
        project: applyOperations(base, action.operations),
      };
    }
    case "cancelPreview":
      return action.base && action.base !== state.previewBase ? state : cancelPreview(state);
    case "undo": {
      const project = state.history.past[state.history.past.length - 1];
      if (!project) return cancelPreview(state);
      const restored = { ...project, commandLog: state.project.commandLog };
      recordCommandMarker(restored, "undo", "Undo transaction");
      return {
        ...state,
        project: restored,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: state.projectRevision + 1,
        autosave: { status: "idle" },
        selection: validSelection(restored, state.selection),
        ...(restored.activeCompositionId !== state.project.activeCompositionId
          ? enterComposition(state, restored)
          : {}),
        history: {
          past: state.history.past.slice(0, -1),
          future: [state.previewBase ?? state.project, ...state.history.future],
        },
      };
    }
    case "redo": {
      const [project, ...future] = state.history.future;
      if (!project) return cancelPreview(state);
      const restored = { ...project, commandLog: state.project.commandLog };
      recordCommandMarker(restored, "redo", "Redo transaction");
      return {
        ...state,
        project: restored,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: state.projectRevision + 1,
        autosave: { status: "idle" },
        selection: validSelection(restored, state.selection),
        ...(restored.activeCompositionId !== state.project.activeCompositionId
          ? enterComposition(state, restored)
          : {}),
        history: { past: [...state.history.past, state.previewBase ?? state.project], future },
      };
    }
    case "select":
      return { ...state, selection: action.ids };
    case "selectKeyframes":
      return { ...state, selectedKeyframes: action.ids };
    case "endScrub":
      return state.scrubId === action.id ? { ...state, scrubId: undefined } : state;
    case "setTime":
      return {
        ...state,
        scrubId: action.scrubId,
        currentTime: Math.max(0, action.time),
        seekRevision: (state.seekRevision ?? 0) + 1,
      };
    case "setPlaybackTime":
      return { ...state, currentTime: Math.max(0, action.time) };
    case "setPlaying":
      return { ...state, playing: action.playing, scrubId: undefined };
    case "setViewportZoom":
      return {
        ...state,
        viewportZoom: normalizeViewportZoom(action.zoom),
        viewportZoomMode: "manual",
      };
    case "fitViewport":
      return {
        ...state,
        viewportZoomMode: action.mode ?? "fit",
        viewportFitRevision: state.viewportFitRevision + 1,
      };
    case "setPreviewQuality":
      return { ...state, previewQuality: action.quality };
    case "setGpuMemoryBudget":
      return { ...state, gpuMemoryBudgetMb: action.budget };
    case "setAntiAliasing":
      return { ...state, antiAliasing: normalizeAntiAliasing(action.mode) };
    case "setViewportNavigationMode":
      return { ...state, viewportNavigationMode: normalizeViewportNavigationMode(action.mode) };
    case "setBottomMode":
      return { ...state, bottomMode: action.mode };
    case "setActiveTool":
      return { ...state, activeTool: action.tool };
    case "toggleView": {
      const key = {
        grid: "showGrid",
        guides: "showGuides",
        origin: "showOrigin",
        layerControls: "showLayerControls",
      }[action.view] as "showGrid" | "showGuides" | "showOrigin" | "showLayerControls";
      return { ...state, [key]: !state[key] };
    }
    case "setMetrics":
      return { ...state, metrics: action.metrics };
    case "setActiveComposition": {
      const composition = state.project.compositions.find(
        (candidate) => candidate.id === action.compositionId,
      );
      if (!composition || composition.id === state.project.activeCompositionId) return state;
      const project = applyOperations(state.previewBase ?? state.project, [
        { type: "setActiveComposition", compositionId: action.compositionId },
      ]);
      recordOperations(project, [
        { type: "setActiveComposition", compositionId: action.compositionId },
      ]);
      return {
        ...state,
        ...transientRevision(state),
        previewBase: undefined,
        project,
        ...enterComposition(state, project),
      };
    }
    case "refreshSource": {
      const active = action.project.compositions.find(
        (c) => c.id === state.project.activeCompositionId,
      );
      const project = active
        ? { ...action.project, activeCompositionId: active.id }
        : action.project;
      const revision = state.projectRevision + 1;
      return {
        ...state,
        project,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: revision,
        savedProjectRevision: revision,
        autosave: { status: "idle" },
        history: { past: [], future: [] },
        selection: validSelection(project, state.selection),
        selectedKeyframes: [],
        currentTime: Math.min(state.currentTime, activeComposition(project).duration),
        seekRevision: (state.seekRevision ?? 0) + 1,
      };
    }
    case "loadProject":
      // Viewer, tool and renderer preferences belong to the editor session, not the document.
      return {
        ...state,
        project: action.project,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: 0,
        loadRevision: state.loadRevision + 1,
        savedProjectRevision: action.markSaved === true ? 0 : null,
        autosave: { status: "idle" },
        history: { past: [], future: [] },
        auditLog: action.project.commandLog.filter((entry) => entry.source === "ai").slice(-100),
        compositionViews: {},
        viewportZoomMode: "fit",
        viewportFitRevision: state.viewportFitRevision + 1,
        ...compositionEntryState(action.project, state.seekRevision),
        scrubId: undefined,
      };
    case "markSaved":
      if (
        state.project.id !== action.projectId ||
        action.revision > state.projectRevision ||
        action.revision < (state.savedProjectRevision ?? 0)
      )
        return state;
      return {
        ...state,
        savedProjectRevision:
          action.revision >= (state.contentRevision ?? state.projectRevision)
            ? state.projectRevision
            : action.revision,
        autosave: { status: "idle" },
      };
    case "autosaveStarted":
      if (state.project.id !== action.projectId || action.revision > state.projectRevision)
        return state;
      return { ...state, autosave: { status: "saving", revision: action.revision } };
    case "autosaveCompleted":
      if (state.project.id !== action.projectId || action.revision > state.projectRevision)
        return state;
      return {
        ...state,
        autosave: { status: "saved", revision: action.revision, at: action.at },
      };
    case "autosaveFailed":
      if (state.project.id !== action.projectId || action.revision > state.projectRevision)
        return state;
      return { ...state, autosave: { status: "error", revision: action.revision } };
  }
}

export function isProjectDirty(
  state: Pick<EditorState, "projectRevision" | "savedProjectRevision">,
) {
  return state.savedProjectRevision !== state.projectRevision;
}

function readViewportNavigationMode(): ViewportNavigationMode {
  try {
    return normalizeViewportNavigationMode(
      window.localStorage.getItem("aster.viewportNavigationMode"),
    );
  } catch {
    return "smooth";
  }
}

function readAntiAliasing(): AntiAliasingMode {
  try {
    return normalizeAntiAliasing(
      window.localStorage.getItem("aster.antiAliasing") ?? DEFAULT_ANTI_ALIASING,
    );
  } catch {
    return DEFAULT_ANTI_ALIASING;
  }
}

function readGpuMemoryBudget(): EditorState["gpuMemoryBudgetMb"] {
  if (typeof window === "undefined") return "auto";
  const value = window.localStorage.getItem("aster.gpuMemoryBudgetMb") ?? "auto";
  if (value === "auto") return value;
  const megabytes = Number(value);
  return isGpuMemoryBudget(megabytes) ? megabytes : "auto";
}

export function readFrameCacheBudget(): number {
  try {
    const value = window.localStorage.getItem("aster.frameCacheBudgetMb");
    return normalizeFrameCacheBudget(value === null ? undefined : Number(value));
  } catch {
    return DEFAULT_FRAME_CACHE_BUDGET_MB;
  }
}

function compositionEntryState(
  project: Project,
  seekRevision = 0,
): Pick<
  EditorState,
  "selection" | "selectedKeyframes" | "currentTime" | "playing" | "seekRevision"
> {
  const composition = activeComposition(project);
  const start = composition.workArea?.start ?? 0;
  return {
    selection: [],
    selectedKeyframes: [],
    currentTime: Number.isFinite(start) && start >= 0 && start < composition.duration ? start : 0,
    playing: false,
    seekRevision: seekRevision + 1,
  };
}

/**
 * Switches the editor to the project's active composition, remembering where the user left the
 * outgoing composition so returning to it restores its playhead and layer selection.
 */
function enterComposition(
  state: EditorState,
  project: Project,
  selection?: readonly Id[],
): Pick<
  EditorState,
  | "compositionViews"
  | "selection"
  | "selectedKeyframes"
  | "currentTime"
  | "playing"
  | "seekRevision"
> {
  const compositionViews = {
    ...state.compositionViews,
    [state.project.activeCompositionId]: {
      time: state.currentTime,
      selection: state.selection,
    },
  };
  const entry = compositionEntryState(project, state.seekRevision);
  const composition = activeComposition(project);
  const remembered = compositionViews[composition.id];
  const time =
    remembered && Number.isFinite(remembered.time)
      ? Math.max(0, Math.min(composition.duration, remembered.time))
      : entry.currentTime;
  return {
    ...entry,
    compositionViews,
    currentTime: time,
    selection: validSelection(project, [...(selection ?? remembered?.selection ?? [])]),
  };
}

function validSelection(project: Project, selection: Id[]): Id[] {
  const composition =
    project.compositions.find((candidate) => candidate.id === project.activeCompositionId) ??
    project.compositions[0];
  if (!composition) return [];
  const ids = new Set(composition.layers.map((layer) => layer.id));
  return selection.filter((id) => ids.has(id));
}

const EditorContext = createContext<
  { state: EditorState; dispatch: Dispatch<EditorAction> } | undefined
>(undefined);

type EditorDocumentState = Pick<
  EditorState,
  "project" | "selection" | "selectedKeyframes" | "showLayerControls"
>;
const EditorDocumentContext = createContext<
  { state: EditorDocumentState; dispatch: Dispatch<EditorAction> } | undefined
>(undefined);

export function EditorProvider({ children }: PropsWithChildren) {
  const [state, dispatch] = useReducer(editorReducer, undefined, createInitialState);
  const [autosaveSeconds, setAutosaveSeconds] = useState(readAutosaveSeconds);
  const latestState = useRef(state);
  const autosaveInFlight = useRef(false);
  const dirty = !state.previewBase && isProjectDirty(state);
  latestState.current = state;

  const persistRecovery = useCallback(async (candidate: EditorState) => {
    if (
      autosaveInFlight.current ||
      candidate.previewBase ||
      !isProjectDirty(candidate) ||
      candidate.projectRevision === 0 ||
      (candidate.autosave.status === "saved" &&
        candidate.autosave.revision === candidate.projectRevision)
    )
      return;
    const projectId = candidate.project.id;
    const revision = candidate.projectRevision;
    autosaveInFlight.current = true;
    dispatch({ type: "autosaveStarted", projectId, revision });
    try {
      await storeRecoverySnapshot(candidate.project);
      dispatch({
        type: "autosaveCompleted",
        projectId,
        revision,
        at: new Date().toISOString(),
      });
    } catch {
      dispatch({ type: "autosaveFailed", projectId, revision });
    } finally {
      autosaveInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    previewFrameCache.setBudgetMb(readFrameCacheBudget());
    if (!isDesktopRuntime()) return;
    void migrateLegacyPreferences(readLegacyRendererPreferences())
      .then((preferences) => {
        previewFrameCache.setBudgetMb(preferences.frameCacheBudgetMb);
        dispatch({ type: "setGpuMemoryBudget", budget: preferences.gpuMemoryBudgetMb });
        dispatch({ type: "setAntiAliasing", mode: preferences.antiAliasing });
        dispatch({ type: "setViewportNavigationMode", mode: preferences.viewportNavigationMode });
        try {
          localStorage.setItem("aster.antiAliasing", preferences.antiAliasing);
          localStorage.setItem("aster.gpuPreference", preferences.gpuPreference);
          localStorage.setItem("aster.viewportNavigationMode", preferences.viewportNavigationMode);
          localStorage.setItem("aster.autosaveSeconds", String(preferences.autosaveSeconds));
          localStorage.setItem("aster.reducedMotion", String(preferences.reducedMotion));
          localStorage.setItem("aster.gpuMemoryBudgetMb", String(preferences.gpuMemoryBudgetMb));
          localStorage.setItem("aster.frameCacheBudgetMb", String(preferences.frameCacheBudgetMb));
          if (preferences.locale) localStorage.setItem("aster.locale", preferences.locale);
          if (preferences.theme) {
            persistThemeColors(preferences.theme);
            applyThemeColors(preferences.theme);
          }
          setAutosaveSeconds(preferences.autosaveSeconds);
        } catch {
          // Electron preferences remain authoritative when renderer storage is unavailable.
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const handlePreferencesChanged = () => {
      setAutosaveSeconds(readAutosaveSeconds());
      applyThemeColors(readThemeColors());
    };
    window.addEventListener(APP_PREFERENCES_CHANGED_EVENT, handlePreferencesChanged);
    return () =>
      window.removeEventListener(APP_PREFERENCES_CHANGED_EVENT, handlePreferencesChanged);
  }, []);

  useEffect(() => {
    if (!dirty || state.projectRevision === 0) return;
    if (state.autosave.status === "saved" && state.autosave.revision === state.projectRevision)
      return;
    if (autosaveSeconds <= 0) return;
    const timer = window.setTimeout(
      () => void persistRecovery(latestState.current),
      autosaveSeconds * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [
    dirty,
    persistRecovery,
    autosaveSeconds,
    state.autosave.revision,
    state.autosave.status,
    state.projectRevision,
  ]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (autosaveSeconds > 0) void persistRecovery(latestState.current);
    }, 60_000);
    const flushWhenHidden = () => {
      if (autosaveSeconds > 0 && document.visibilityState === "hidden")
        void persistRecovery(latestState.current);
    };
    const warnBeforeBrowserUnload = (event: BeforeUnloadEvent) => {
      if (!isProjectDirty(latestState.current)) return;
      if (autosaveSeconds > 0) void persistRecovery(latestState.current);
      if (!isDesktopRuntime()) event.preventDefault();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("beforeunload", warnBeforeBrowserUnload);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("beforeunload", warnBeforeBrowserUnload);
    };
  }, [autosaveSeconds, persistRecovery]);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  // Timeline rows do not depend on the playback clock or profiler samples.
  const documentValue = useMemo(
    () => ({
      state: {
        project: state.project,
        selection: state.selection,
        selectedKeyframes: state.selectedKeyframes,
        showLayerControls: state.showLayerControls,
      },
      dispatch,
    }),
    [state.project, state.selection, state.selectedKeyframes, state.showLayerControls],
  );
  return (
    <EditorContext.Provider value={value}>
      <EditorDocumentContext.Provider value={documentValue}>
        {children}
      </EditorDocumentContext.Provider>
    </EditorContext.Provider>
  );
}

function readAutosaveSeconds(): number {
  try {
    const seconds = Number(localStorage.getItem("aster.autosaveSeconds") ?? 30);
    return seconds === 0 || seconds === 15 || seconds === 30 || seconds === 60 ? seconds : 30;
  } catch {
    return 30;
  }
}

function readLegacyRendererPreferences(): UserPreferencePatch {
  try {
    const autosaveValue = localStorage.getItem("aster.autosaveSeconds");
    const autosave = Number(autosaveValue);
    const gpuBudget = localStorage.getItem("aster.gpuMemoryBudgetMb");
    const locale = localStorage.getItem("aster.locale");
    const patch: UserPreferencePatch = {
      ...(localStorage.getItem("aster.viewportNavigationMode") !== null
        ? { viewportNavigationMode: readViewportNavigationMode() }
        : {}),
      ...(localStorage.getItem("aster.antiAliasing") !== null
        ? { antiAliasing: readAntiAliasing() }
        : {}),
      ...(autosaveValue !== null &&
      (autosave === 0 || autosave === 15 || autosave === 30 || autosave === 60)
        ? { autosaveSeconds: autosave }
        : {}),
      ...(localStorage.getItem("aster.reducedMotion") === "true" ? { reducedMotion: true } : {}),
      ...(locale === "en-US" || locale === "zh-CN" ? { locale } : {}),
    };
    if (gpuBudget === "auto") patch.gpuMemoryBudgetMb = "auto";
    else {
      const megabytes = Number(gpuBudget);
      if (isGpuMemoryBudget(megabytes)) patch.gpuMemoryBudgetMb = megabytes;
    }
    return patch;
  } catch {
    return {};
  }
}

export function useEditor() {
  const context = useContext(EditorContext);
  if (!context) throw new Error("useEditor must be used inside EditorProvider");
  return context;
}

export function useEditorDocument() {
  const context = useContext(EditorDocumentContext);
  if (!context) throw new Error("useEditorDocument must be used inside EditorProvider");
  return context;
}

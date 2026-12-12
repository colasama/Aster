import {
  createContext,
  type Dispatch,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
import { ProjectSession } from "../core/session/project-session";
import {
  createProjectState,
  isProjectDirty,
  type ProjectAction,
  type ProjectState,
  projectReducer,
} from "../core/session/project-state";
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

export { isProjectDirty };

export interface EditorState extends ProjectState {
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
  metrics: RendererMetrics;
}
export interface CompositionViewState {
  readonly time: number;
  readonly selection: readonly Id[];
}

type EditorProjectAction = ProjectAction & { select?: Id[] };
export type EditorAction =
  | EditorProjectAction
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
  | { type: "setMetrics"; metrics: RendererMetrics };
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

export function createInitialState(
  document = createProjectState(createDemoProject()),
): EditorState {
  return {
    ...document,
    selection: [],
    selectedKeyframes: [],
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
    metrics: initialMetrics,
  };
}

function projectView(
  state: EditorState,
  next: ProjectState,
  action: EditorProjectAction,
): EditorState {
  if (next === state) return state;
  const { project } = next;
  const result = { ...state, ...next };
  switch (action.type) {
    case "loadProject":
      return {
        ...result,
        compositionViews: {},
        viewportZoomMode: "fit",
        viewportFitRevision: state.viewportFitRevision + 1,
        ...compositionEntryState(project, state.seekRevision),
        scrubId: undefined,
      };
    case "refreshSource":
      return {
        ...result,
        selection: validSelection(project, state.selection),
        selectedKeyframes: [],
        currentTime: Math.min(state.currentTime, activeComposition(project).duration),
        seekRevision: (state.seekRevision ?? 0) + 1,
      };
    case "operation":
    case "undo":
    case "redo":
    case "setActiveComposition":
      if (project.activeCompositionId !== state.project.activeCompositionId)
        return { ...result, ...enterComposition(state, project, action.select) };
      if (action.type === "operation")
        return { ...result, selection: action.select ?? state.selection };
      return { ...result, selection: validSelection(project, state.selection) };
    default:
      return result;
  }
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  return reduceEditor(state, action, (event) =>
    projectView(state, projectReducer(state, event), event),
  );
}

function reduceEditor(
  state: EditorState,
  action: EditorAction,
  document: (action: EditorProjectAction) => EditorState,
): EditorState {
  switch (action.type) {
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
    default:
      return document(action);
  }
}

/** Compose the session snapshot with presentation state. Project updates run
 * synchronously, even if React coalesces several notifications into one render. */
function createEditorStore() {
  const session = new ProjectSession(createDemoProject());
  let state = createInitialState(session.state);
  const listeners = new Set<() => void>();
  function update(next: EditorState) {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  }
  session.subscribe((next, action) => update(projectView(state, next, action)));
  return {
    session,
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: (action: EditorAction) =>
      update(
        reduceEditor(state, action, (event) => {
          session.dispatch(event);
          return state;
        }),
      ),
  };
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
  { state: EditorState; dispatch: Dispatch<EditorAction>; session: ProjectSession } | undefined
>(undefined);

type EditorDocumentState = Pick<
  EditorState,
  "project" | "selection" | "selectedKeyframes" | "showLayerControls"
>;
const EditorDocumentContext = createContext<
  { state: EditorDocumentState; dispatch: Dispatch<EditorAction> } | undefined
>(undefined);

export function EditorProvider({ children }: PropsWithChildren) {
  const [store] = useState(createEditorStore);
  const { dispatch, session } = store;
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [autosaveSeconds, setAutosaveSeconds] = useState(readAutosaveSeconds);
  const latestState = useRef(state);
  const autosaveInFlight = useRef(false);
  const dirty = !state.previewBase && isProjectDirty(state);
  latestState.current = state;

  const persistRecovery = useCallback(
    async (candidate: EditorState) => {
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
    },
    [dispatch],
  );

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
  }, [dispatch]);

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
  const value = useMemo(() => ({ state, dispatch, session }), [state, dispatch, session]);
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
    [dispatch, state.project, state.selection, state.selectedKeyframes, state.showLayerControls],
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

import { recordCommandMarker, recordOperations } from "../editing/command-log";
import { applyOperations, type Operation } from "../editing/operations";
import { recordRestoration } from "../editing/project-changes";
import type { Id, Project, ProjectCommandEntry } from "../types";

export interface ProjectState {
  project: Project;
  /** Preview operations always use the immutable document at gesture start. */
  previewBase?: Project;
  /** Earliest revision of the content being saved, unaffected by view navigation. */
  contentRevision?: number;
  projectRevision: number;
  loadRevision: number;
  savedProjectRevision: number | null;
  autosave: {
    status: "idle" | "saving" | "saved" | "error";
    revision?: number;
    at?: string;
  };
  history: { past: Project[]; future: Project[] };
  auditLog: ProjectCommandEntry[];
}

export type Metadata = Pick<ProjectCommandEntry, "source" | "summary">;
export type ProjectAction =
  | { type: "operation"; operations: Operation[]; historyBase?: Project; metadata?: Metadata }
  | { type: "previewOperation"; operations: Operation[]; base?: Project }
  | { type: "cancelPreview"; base?: Project }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "setActiveComposition"; compositionId: Id }
  | { type: "refreshSource"; project: Project }
  | { type: "loadProject"; project: Project; markSaved?: boolean }
  | { type: "markSaved"; projectId: Id; revision: number }
  | { type: "autosaveStarted"; projectId: Id; revision: number }
  | { type: "autosaveCompleted"; projectId: Id; revision: number; at: string }
  | { type: "autosaveFailed"; projectId: Id; revision: number };

export function createProjectState(project: Project, revision = 0, saved = true): ProjectState {
  return {
    project,
    previewBase: undefined,
    contentRevision: undefined,
    projectRevision: revision,
    loadRevision: 0,
    savedProjectRevision: saved ? revision : null,
    autosave: { status: "idle" },
    history: { past: [], future: [] },
    auditLog: project.commandLog.filter((entry) => entry.source === "ai").slice(-100),
  };
}

export function isProjectDirty(
  state: Pick<ProjectState, "projectRevision" | "savedProjectRevision">,
) {
  return state.savedProjectRevision !== state.projectRevision;
}

function transient(state: ProjectState, project: Project, previewBase?: Project): ProjectState {
  const projectRevision = state.projectRevision + 1;
  return {
    ...state,
    project,
    previewBase,
    projectRevision,
    contentRevision: state.contentRevision ?? state.projectRevision,
    savedProjectRevision: isProjectDirty(state) ? state.savedProjectRevision : projectRevision,
  };
}

export function projectReducer(state: ProjectState, action: ProjectAction): ProjectState {
  const base = state.previewBase ?? state.project;
  const revision = state.projectRevision + 1;
  const { past, future } = state.history;
  switch (action.type) {
    case "operation": {
      if (action.historyBase && action.historyBase !== base) return state;
      const project = applyOperations(base, action.operations);
      const entry = recordOperations(project, action.operations, action.metadata);
      return {
        ...state,
        project,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: revision,
        autosave: { status: "idle" },
        history: { past: [...past.slice(-99), base], future: [] },
        auditLog: entry.source === "ai" ? [...state.auditLog.slice(-99), entry] : state.auditLog,
      };
    }
    case "previewOperation":
      return action.base && action.base !== base
        ? state
        : transient(state, applyOperations(base, action.operations), base);
    case "cancelPreview":
      return !state.previewBase || (action.base && action.base !== base)
        ? state
        : transient(state, base);
    case "undo":
    case "redo": {
      const undo = action.type === "undo";
      const target = undo ? past.at(-1) : future[0];
      if (!target) return state.previewBase ? transient(state, base) : state;
      const project = { ...target, commandLog: base.commandLog };
      recordCommandMarker(project, action.type, undo ? "Undo transaction" : "Redo transaction");
      recordRestoration(target, project);
      return {
        ...state,
        project,
        previewBase: undefined,
        contentRevision: undefined,
        projectRevision: revision,
        autosave: { status: "idle" },
        history: undo
          ? { past: past.slice(0, -1), future: [base, ...future] }
          : { past: [...past, base], future: future.slice(1) },
      };
    }
    case "setActiveComposition": {
      if (
        action.compositionId === base.activeCompositionId ||
        !base.compositions.some((c) => c.id === action.compositionId)
      )
        return state;
      const project = applyOperations(base, [action]);
      recordOperations(project, [action]);
      return transient(state, project);
    }
    case "refreshSource": {
      const active = base.activeCompositionId;
      const project = action.project.compositions.some((c) => c.id === active)
        ? { ...action.project, activeCompositionId: active }
        : action.project;
      return { ...createProjectState(project, revision), loadRevision: state.loadRevision };
    }
    case "loadProject":
      return {
        ...createProjectState(action.project, revision, action.markSaved === true),
        loadRevision: state.loadRevision + 1,
      };
    default:
      if (
        state.project.id !== action.projectId ||
        action.revision > state.projectRevision ||
        action.revision < (state.savedProjectRevision ?? 0)
      )
        return state;
      if (action.type === "markSaved")
        return {
          ...state,
          savedProjectRevision:
            action.revision >= (state.contentRevision ?? state.projectRevision)
              ? state.projectRevision
              : action.revision,
          autosave: { status: "idle" },
        };
      if (action.revision < (state.contentRevision ?? state.projectRevision)) return state;
      return {
        ...state,
        autosave: {
          revision: action.revision,
          status:
            action.type === "autosaveStarted"
              ? "saving"
              : action.type === "autosaveCompleted"
                ? "saved"
                : "error",
          ...(action.type === "autosaveCompleted" ? { at: action.at } : {}),
        },
      };
  }
}

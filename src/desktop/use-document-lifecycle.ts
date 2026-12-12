import {
  type Dispatch,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { logger } from "../core/logger";
import {
  clearRecoverySnapshot,
  loadProjectBundle,
  openProjectFromSystemPath,
  projectDocumentWithMediaImports,
  readRecoverySnapshotForCurrentProject,
  saveProjectDocument,
} from "../core/project/project-file";
import { reportUiError } from "../errors/report-ui-error";
import { useI18n } from "../i18n/react";
import type { EditorAction, EditorState } from "../state/editor-store";
import { isProjectDirty } from "../state/editor-store";
import {
  authorizeRecentProject,
  documentLifecycle,
  getPreferences,
  isDesktopRuntime,
  onProjectOpenAvailable,
  takeNextProjectOpen,
} from "./api";
import type { AppPreferences } from "./preferences";
import { sourceSession } from "./source-session";
import { recoverStartupDocument } from "./startup-document";

export interface DocumentLifecycleController {
  dirty: boolean;
  startOpen: boolean;
  setStartOpen(open: boolean): void;
  recentProjects: string[];
  refreshPreferences(): Promise<AppPreferences | undefined>;
  save(chooseDirectory?: boolean): Promise<string | undefined>;
  guardReplacement(): Promise<boolean>;
  openRecent(path: string): Promise<boolean | undefined>;
}

export function useDocumentLifecycle(
  state: EditorState,
  dispatch: Dispatch<EditorAction>,
): DocumentLifecycleController {
  const { t } = useI18n();
  const latestState = useRef(state);
  const firstRequest = useRef(true);
  const [startRevision, setStartRevision] = useState<number>();
  const requestPending = useRef(false);
  const handlingSystemRequest = useRef(false);
  const saveInFlight = useRef<Promise<string | undefined> | undefined>(undefined);
  const [recentProjects, setRecentProjects] = useState<string[]>([]);
  const draft = useSyncExternalStore(sourceSession.subscribe, sourceSession.hasDraft);
  const dirty = isProjectDirty(state) || draft;
  latestState.current = state;

  useLayoutEffect(
    () =>
      sourceSession.connect({
        state: () => latestState.current,
        dispatch,
        load: loadProjectBundle,
        document: (project) => projectDocumentWithMediaImports(project, "native"),
        clearRecovery: clearRecoverySnapshot,
      }),
    [dispatch],
  );

  useLayoutEffect(() => {
    sourceSession.committed(state.history, state.previewBase);
  }, [state.history, state.previewBase]);

  const refreshPreferences = useCallback(async () => {
    if (!isDesktopRuntime()) return undefined;
    try {
      const preferences = await getPreferences();
      setRecentProjects(preferences.recentProjects);
      return preferences;
    } catch (error) {
      logger.warn("preferences", "read_failed", undefined, error);
      return undefined;
    }
  }, []);

  const save = useCallback(
    (chooseDirectory = false) => {
      if (saveInFlight.current) return saveInFlight.current;
      const persist = async () => {
        if (sourceSession.saveDraft) {
          if (!(await sourceSession.saveDraft())) return;
          if (!chooseDirectory) return sourceSession.summary?.root;
        }
        const candidate = latestState.current;
        const path = await saveProjectDocument(
          candidate.previewBase ?? candidate.project,
          chooseDirectory,
        );
        if (!path) return;
        dispatch({
          type: "markSaved",
          projectId: candidate.project.id,
          revision: candidate.projectRevision,
        });
        await refreshPreferences();
        return path;
      };
      const request = persist().finally(() => {
        saveInFlight.current = undefined;
      });
      saveInFlight.current = request;
      return request;
    },
    [dispatch, refreshPreferences],
  );

  const guardReplacement = useCallback(async () => {
    if (!isProjectDirty(latestState.current) && !sourceSession.hasDraft()) return true;
    if (!isDesktopRuntime()) {
      if (!window.confirm("Discard unsaved changes?")) return false;
      await clearRecoverySnapshot();
      return true;
    }
    const current = latestState.current;
    const decision = await documentLifecycle().confirmReplace({
      dirty: true,
      projectName: current.project.name,
    });
    if (decision === "cancel") return false;
    if (decision === "save") return Boolean(await save());
    await clearRecoverySnapshot();
    return true;
  }, [save]);

  const applySystemRequest = useCallback(async () => {
    if (handlingSystemRequest.current) {
      requestPending.current = true;
      return;
    }
    handlingSystemRequest.current = true;
    const startup = firstRequest.current;
    firstRequest.current = false;
    const initial = latestState.current;
    const pristine = () =>
      latestState.current.loadRevision === initial.loadRevision &&
      latestState.current.projectRevision === initial.projectRevision &&
      !isProjectDirty(latestState.current) &&
      !sourceSession.hasDraft();
    const interactive =
      !window.asterDesktop?.backgroundAutomation && !window.asterDesktop?.referenceRenderer;
    let recovering = false;
    try {
      const request = isDesktopRuntime() ? await takeNextProjectOpen() : undefined;
      if (!request) {
        if (!startup || !interactive) return;
        const preferences = await refreshPreferences();
        if (!pristine() || requestPending.current) return;
        recovering = true;
        const recovered = await recoverStartupDocument(preferences?.lastProjectPath, pristine);
        if (recovered) dispatch({ type: "loadProject", ...recovered });
        else if (pristine()) setStartRevision(initial.loadRevision);
        return;
      }
      requestPending.current = true;
      if (!request.path && !(await guardReplacement())) return;
      const selected = request.path
        ? await openProjectFromSystemPath(request.path, guardReplacement)
        : undefined;
      if (request.path && !selected) return;
      const recovery = request.recoverAutosave
        ? await readRecoverySnapshotForCurrentProject()
        : undefined;
      if (recovery) {
        dispatch({ type: "loadProject", project: recovery, markSaved: false });
        logger.info("project", "system_recovery_loaded", {
          sourcePath: request.path ? "project" : "browser_snapshot",
        });
      } else if (selected) {
        dispatch({ type: "loadProject", project: selected.project, markSaved: true });
      }
      await refreshPreferences();
    } catch (error) {
      if (startup && interactive && pristine()) setStartRevision(initial.loadRevision);
      reportUiError(t, recovering ? "projectRecovery" : "projectOpen", error, {
        scope: { area: "project", projectId: latestState.current.project.id },
      });
    } finally {
      handlingSystemRequest.current = false;
      if (requestPending.current) {
        requestPending.current = false;
        window.setTimeout(() => void applySystemRequest(), 0);
      }
    }
  }, [dispatch, guardReplacement, refreshPreferences, t]);

  const openRecent = useCallback(
    async (path: string) => {
      if (!isDesktopRuntime() || !(await authorizeRecentProject(path))) {
        await refreshPreferences();
        return false;
      }
      try {
        const selected = await openProjectFromSystemPath(path, guardReplacement);
        if (!selected) return undefined;
        dispatch({ type: "loadProject", project: selected.project, markSaved: true });
        await refreshPreferences();
        return true;
      } catch (error) {
        reportUiError(t, "projectOpen", error, {
          scope: { area: "project", projectId: latestState.current.project.id },
        });
        return false;
      }
    },
    [dispatch, guardReplacement, refreshPreferences, t],
  );

  useLayoutEffect(() => {
    if (!isDesktopRuntime()) return;
    documentLifecycle().updateState({
      dirty,
      projectName: state.project.name,
    });
  }, [dirty, state.project.name]);

  useEffect(() => {
    void applySystemRequest();
    if (!isDesktopRuntime()) return;
    const removeCloseListener = documentLifecycle().onCloseRequested((action) => {
      if (action === "discard") {
        void clearRecoverySnapshot()
          .then(() => documentLifecycle().confirmClose())
          .catch((error: unknown) => {
            reportUiError(t, "projectRecovery", error, {
              scope: { area: "project", projectId: latestState.current.project.id },
            });
          });
        return;
      }
      void save()
        .then((path) => {
          if (path) return documentLifecycle().confirmClose();
          return undefined;
        })
        .catch((error: unknown) => {
          reportUiError(t, "projectSave", error, {
            scope: { area: "project", projectId: latestState.current.project.id },
          });
        });
    });
    const removeProjectListener = onProjectOpenAvailable(() => void applySystemRequest());
    return () => {
      removeCloseListener();
      removeProjectListener();
    };
  }, [applySystemRequest, save, t]);

  return {
    dirty,
    startOpen: startRevision === state.loadRevision,
    setStartOpen: (open) => setStartRevision(open ? state.loadRevision : undefined),
    recentProjects,
    refreshPreferences,
    save,
    guardReplacement,
    openRecent,
  };
}

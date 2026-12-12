import { logger } from "../core/logger";
import {
  clearCurrentProjectPath,
  clearRecoverySnapshot,
  currentProjectPath,
  loadProjectFromPath,
  readNativeRecoverySnapshotForCurrentProject,
  readRecoverySnapshot,
} from "../core/project/project-file";
import type { Project } from "../core/types";
import { authorizeRecentProject, documentLifecycle, isDesktopRuntime } from "./api";

/** Bind a recovered document to disk only when it belongs to the last saved project. */
export async function recoverStartupDocument(path: string | undefined, isCurrent: () => boolean) {
  const assertCurrent = () => {
    if (!isCurrent()) throw new Error("Startup recovery was superseded");
  };
  let recovery = await readRecoverySnapshot(undefined, assertCurrent);
  let saved: Project | undefined;
  let boundPath: string | undefined;
  const release = () => {
    if (boundPath && currentProjectPath() === boundPath) clearCurrentProjectPath();
  };
  try {
    if (
      path &&
      (recovery || (await documentLifecycle().hasStartupAutosave())) &&
      (await authorizeRecentProject(path)) &&
      isCurrent()
    ) {
      const result = await loadProjectFromPath(path, {
        assertCurrent,
        loaded: () => {
          boundPath = currentProjectPath();
        },
      });
      saved = result.project;
      const native = await readNativeRecoverySnapshotForCurrentProject(assertCurrent);
      if (native && native.id !== saved.id)
        logger.warn("project", "native_recovery_project_mismatch");
      if (native?.id === saved.id) recovery = native;
    }
    if (!recovery || !isCurrent()) return release();
    const accept = isDesktopRuntime()
      ? await documentLifecycle().confirmRecovery(recovery.name)
      : window.confirm(`Recover autosaved project “${recovery.name}”?`);
    if (!isCurrent()) return release();
    if (accept) {
      if (saved && recovery.id !== saved.id) release();
      return { project: recovery, markSaved: false };
    }
    await clearRecoverySnapshot();
    if (!isCurrent()) return release();
    if (saved) return { project: saved, markSaved: true };
  } catch (error) {
    release();
    if (!isCurrent()) return;
    throw error;
  }
}

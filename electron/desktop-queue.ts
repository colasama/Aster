import { join } from "node:path";
import { BrowserWindow, shell } from "electron";
import { renderQueueView } from "../src/core/rendering/render-queue.js";
import type { DesktopPaths } from "./desktop-paths.js";
import { type EditorIpc, isRecord } from "./editor-ipc.js";
import type { AsterLogger } from "./logger.js";
import { RenderMediaSnapshotStore } from "./render-media-snapshot-store.js";
import { enqueueAuthorized } from "./render-queue-enqueue.js";
import { RenderQueueManager } from "./render-queue-manager.js";
import { isRenderDestinationAuthorized, ownedRenderOutputPath } from "./render-queue-paths.js";
import { RenderQueueStore } from "./render-queue-store.js";

export async function openDesktopQueue(profile: string, logger: AsterLogger) {
  const renderQueueStore = new RenderQueueStore(profile);
  const renderQueueStatus = await renderQueueStore.initialize();
  const renderMediaSnapshots = new RenderMediaSnapshotStore(
    join(profile, "render-media-snapshots"),
  );
  // A newer queue schema may reference snapshot layouts this build cannot enumerate. Preserve
  // them verbatim together with the future queue document instead of treating them as orphans.
  if (!renderQueueStatus.incompatibleFuture)
    await renderMediaSnapshots.prune(
      new Set(renderQueueStore.snapshot().items.map((item) => item.manifest.id)),
    );
  if (renderQueueStatus.recoveredBackup) logger.warn("render_queue", "backup_recovered");
  if (renderQueueStatus.resetInvalid) logger.warn("render_queue", "invalid_document_reset");
  if (renderQueueStatus.incompatibleFuture)
    logger.warn("render_queue", "future_document_preserved");
  if (renderQueueStatus.interruptedJobs > 0)
    logger.warn("render_queue", "interrupted_jobs_recovered", {
      count: renderQueueStatus.interruptedJobs,
    });
  const renderQueueManager = new RenderQueueManager(
    renderQueueStore,
    (state) => {
      void renderMediaSnapshots
        .prune(new Set(state.items.map((item) => item.manifest.id)))
        .catch((error: unknown) =>
          logger.warn("render_queue", "media_snapshot_prune_failed", {
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      const view = renderQueueView(state);
      for (const window of BrowserWindow.getAllWindows())
        window.webContents.send("aster:render-queue-changed", view);
    },
    undefined,
    (error) => logger.error("render_queue", "scheduling_failed", error),
  );

  return { manager: renderQueueManager, snapshots: renderMediaSnapshots };
}
export function registerQueueIpc(
  editor: EditorIpc,
  renderQueue: RenderQueueManager,
  mediaSnapshots: RenderMediaSnapshotStore,
  paths: DesktopPaths,
) {
  function assertRenderOutputPathsAuthorized(value: unknown): void {
    if (!isRecord(value) || !Array.isArray(value.outputs))
      throw new Error("Render queue manifest outputs are invalid");
    for (const output of value.outputs) {
      if (!isRecord(output) || typeof output.destination !== "string")
        throw new Error("Render queue output destination is invalid");
      if (!isRenderDestinationAuthorized(output.destination, paths.grantedPaths))
        throw new Error("Render queue output destination was not selected by the user");
    }
  }

  editor.handle("aster:render-queue-get", () => renderQueueView(renderQueue.snapshot()));
  editor.handle("aster:render-queue-enqueue", async (_event, value: unknown) => {
    assertRenderOutputPathsAuthorized(value);
    return enqueueAuthorized(renderQueue, mediaSnapshots, value, paths.allowedAssets);
  });
  editor.handle("aster:render-queue-command", async (_event, value: unknown) =>
    renderQueueView(await renderQueue.command(value)),
  );
  editor.handle("aster:render-queue-reveal", (_event, value: unknown) => {
    shell.showItemInFolder(ownedRenderOutputPath(renderQueue.snapshot(), value));
  });
}

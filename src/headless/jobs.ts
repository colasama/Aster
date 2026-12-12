import { join } from "node:path";
import { authorRuntime, resolvePlugins } from "../../electron/author-runtime";
import { NativeQueueHostFactory } from "../../electron/native-queue-host";
import { RenderMediaSnapshotStore } from "../../electron/render-media-snapshot-store";
import {
  captureAuthorizedRenderQueueInput,
  identifyRenderQueueInput,
} from "../../electron/render-queue-enqueue";
import { RenderQueueManager } from "../../electron/render-queue-manager";
import { renderPathKey } from "../../electron/render-queue-paths";
import { RenderQueueStore } from "../../electron/render-queue-store";
import type { AutomationContext } from "../ai/automation-context";
import { type RenderQueueViewState, renderQueueView } from "../core/rendering/render-queue";
import { EMPTY_RENDER_MEDIA_SNAPSHOT } from "../render-queue/render-media-codec";
import type { HeadlessMedia } from "./media";

/** The stdio connection owns its queue and the immutable media captured for each job. */
export async function startJobs(directory: string, media: HeadlessMedia) {
  const store = new RenderQueueStore(directory);
  await store.initialize();
  const snapshots = new RenderMediaSnapshotStore(join(directory, "media"));
  const listeners = new Set<(state: RenderQueueViewState) => void>();
  const manager = new RenderQueueManager(store, (state) => {
    const view = renderQueueView(state);
    for (const listener of listeners) listener(view);
  });
  const factory = new NativeQueueHostFactory({
    temporaryRoot: directory,
    runtime: authorRuntime(),
    resolvePlugins,
    authorizeMedia: (manifest) =>
      snapshots.authorizeLaunch(
        manifest.id,
        manifest.renderMediaSnapshot ?? EMPTY_RENDER_MEDIA_SNAPSHOT,
        {
          allowedAssets: new Map(),
        },
      ),
    onError: console.error,
  });
  await manager.startScheduler(factory);
  const queue: ReturnType<AutomationContext["queue"]> = {
    snapshot: async () => renderQueueView(manager.snapshot()),
    async enqueue(manifest) {
      const allowed = new Map(media.authorizedPaths().map((path) => [renderPathKey(path), path]));
      const pending = await captureAuthorizedRenderQueueInput(
        identifyRenderQueueInput(manifest),
        snapshots,
        allowed,
      );
      try {
        return renderQueueView(await manager.enqueue(pending.input));
      } finally {
        if (manager.snapshot().items.some((item) => item.manifest.id === pending.jobId))
          snapshots.commit(pending.jobId);
        else await snapshots.discard(pending.jobId);
      }
    },
    command: async (command) => renderQueueView(await manager.command(command)),
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    queue,
    async close() {
      await manager.shutdown();
      await factory.dispose();
    },
  };
}

import { projectDocumentForPersistence } from "../core/project/project-file";
import {
  type EnqueueRenderJobInput,
  MAX_RENDER_SNAPSHOT_BYTES,
} from "../core/rendering/render-queue";
import { runCpuTask } from "../core/scheduling/cpu-scheduler";
import type { Composition, Project } from "../core/types";
import { createFrozenRenderJob, type FrozenJobOptions } from "./frozen-job";
import { createRenderMediaSnapshot } from "./render-media-manifest";

export * from "./frozen-job";

export interface RenderQueueJobOptions extends FrozenJobOptions {
  readonly composition: Composition;
  readonly project: Project;
}
export async function createRenderQueueJobAsync(
  options: RenderQueueJobOptions,
): Promise<EnqueueRenderJobInput> {
  // Capture the document and composition descriptor before yielding to the CPU worker. Queue
  // manifests must describe the exact serialized snapshot even if the editor advances meanwhile.
  const project = projectDocumentForPersistence(options.project);
  const composition = project.compositions.find(
    (candidate) => candidate.id === options.composition.id,
  );
  if (!composition)
    throw new Error("Render queue composition is not present in the captured project snapshot");
  const [projectSnapshot, renderMediaSnapshot] = await Promise.all([
    runCpuTask(
      {
        kind: "serialize-json",
        maxOutputCharacters: MAX_RENDER_SNAPSHOT_BYTES / 2,
        spacing: 2,
        trailingNewline: true,
        value: project,
      },
      { priority: "interactive", timeoutMs: 120_000 },
    ),
    createRenderMediaSnapshot(options.project, composition.id),
  ]);
  return createFrozenRenderJob({ ...options, composition }, projectSnapshot, renderMediaSnapshot);
}

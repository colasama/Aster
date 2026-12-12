import { createRenderQueue, enqueueRenderJob } from "../src/core/rendering/render-queue.js";
import {
  createFrozenRenderJob,
  defaultRenderOutputOptions,
  type FrozenJobOptions,
} from "../src/render-queue/frozen-job.js";
import { EMPTY_RENDER_MEDIA_SNAPSHOT } from "../src/render-queue/render-media-codec.js";
import type { NativeResources } from "./author-runtime.js";

type Composition = FrozenJobOptions["composition"] & {
  layers: Array<{ id: string; solo?: boolean }>;
};
interface Document {
  activeCompositionId: string;
  compositions: Composition[];
}

export function captureDocument(value: unknown) {
  const project = structuredClone(value) as Document;
  const composition = project?.compositions?.find(
    (item) => item.id === project.activeCompositionId,
  );
  if (!composition || !Number.isFinite(composition.duration) || composition.duration <= 0)
    throw new Error("Active composition is unavailable");
  return { project, composition };
}

export type ExportRequest = { kind: "still"; time: number } | { kind: "mp4"; audio: boolean };

export function captureJob(
  document: ReturnType<typeof captureDocument>,
  destination: string,
  request: ExportRequest,
  resources: NativeResources,
) {
  const { composition, project } = document;
  const output =
    request.kind === "mp4"
      ? { ...defaultRenderOutputOptions("mp4"), includeAudio: request.audio }
      : defaultRenderOutputOptions("still");
  const job = createFrozenRenderJob(
    {
      composition,
      projectRevision: resources.projectRevision ?? 0,
      output,
      destination,
      range: request.kind === "mp4" ? "composition" : "currentFrame",
      currentTime: request.kind === "still" ? request.time : 0,
    },
    JSON.stringify(project),
    resources.renderMediaSnapshot ?? EMPTY_RENDER_MEDIA_SNAPSHOT,
  );
  return enqueueRenderJob(createRenderQueue(), job).items[0];
}

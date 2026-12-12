import { randomUUID } from "node:crypto";
import { renderQueueView } from "../src/core/rendering/render-queue.js";
import { EMPTY_RENDER_MEDIA_SNAPSHOT } from "../src/render-queue/render-media-codec.js";
import type { RenderMediaSnapshotStore } from "./render-media-snapshot-store.js";
import type { RenderQueueManager } from "./render-queue-manager.js";

export interface IdentifiedRenderQueueInput {
  readonly jobId: string;
  readonly input: Record<string, unknown> & { readonly id: string };
}

/**
 * Assigns the durable job identity before any job-owned media is captured. The renderer enqueue
 * contract intentionally permits an omitted ID, while every snapshot and lifecycle command must
 * use the same normalized identity as the core queue manifest.
 */
export function identifyRenderQueueInput(
  value: unknown,
  createId: () => string = randomUUID,
): IdentifiedRenderQueueInput {
  if (!isRecord(value)) throw new Error("Render queue manifest is invalid");
  const jobId = boundedJobId(value.id === undefined ? createId() : value.id);
  return { jobId, input: { ...value, id: jobId } };
}

export async function captureAuthorizedRenderQueueInput(
  identified: IdentifiedRenderQueueInput,
  mediaSnapshots: Pick<RenderMediaSnapshotStore, "capture">,
  allowedAssets: Map<string, string>,
): Promise<IdentifiedRenderQueueInput> {
  const renderMediaSnapshot = await mediaSnapshots.capture(
    identified.jobId,
    typeof identified.input.renderMediaSnapshot === "string"
      ? identified.input.renderMediaSnapshot
      : EMPTY_RENDER_MEDIA_SNAPSHOT,
    { allowedAssets },
  );
  return {
    jobId: identified.jobId,
    input: { ...identified.input, renderMediaSnapshot },
  };
}

function boundedJobId(value: unknown): string {
  if (typeof value !== "string") throw new Error("Render queue job ID is invalid");
  const normalized = value.trim();
  if (!normalized || normalized.length > 128 || normalized.includes("\0"))
    throw new Error("Render queue job ID is invalid");
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function enqueueAuthorized(
  manager: RenderQueueManager,
  snapshots: RenderMediaSnapshotStore,
  value: unknown,
  allowedAssets: Map<string, string>,
) {
  const identified = identifyRenderQueueInput(value);
  const persisted = () =>
    manager.snapshot().items.some((item) => item.manifest.id === identified.jobId);
  if (persisted()) throw new Error(`Render job ${identified.jobId} already exists`);
  const pending = await captureAuthorizedRenderQueueInput(identified, snapshots, allowedAssets);
  try {
    return renderQueueView(await manager.enqueue(pending.input));
  } finally {
    // Scheduling may fail after persistence. Retain assets for retry only if the job exists.
    if (persisted()) snapshots.commit(pending.jobId);
    else await snapshots.discard(pending.jobId);
  }
}

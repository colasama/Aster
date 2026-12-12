import { describe, expect, it } from "vitest";
import {
  acknowledgeRenderPaused,
  claimRenderJob,
  completeRenderJob,
  createRenderQueue,
  enqueueRenderJob,
  markRenderJobRunning,
  migrateRenderQueue,
  recoverInterruptedRenderJobs,
  removeRenderJob,
  requestRenderPause,
  retryRenderJob,
  serializeRenderQueue,
  updateRenderProgress,
} from "./render-queue";

function input(id: string, priority = 0) {
  return {
    id,
    compositionId: "composition-1",
    compositionName: "Main",
    projectRevision: 7,
    projectSnapshot: '{"schemaVersion":3}',
    width: 1920,
    height: 1080,
    frameRate: { numerator: 30_000, denominator: 1_001 },
    startFrame: 10,
    endFrameExclusive: 20,
    outputs: [
      {
        id: `${id}-output`,
        kind: "mp4" as const,
        destination: `C:\\renders\\${id}.mp4`,
        codec: "h264" as const,
        bitrateMbps: 24,
        includeAudio: true,
      },
    ],
    priority,
    createdAt: "2026-08-30T00:00:00.000Z",
  };
}

describe("render queue", () => {
  it("captures immutable manifests and rejects invalid snapshot/output bounds", () => {
    const state = enqueueRenderJob(createRenderQueue(), input("job-1"));
    expect(state).toMatchObject({
      schemaVersion: 1,
      revision: 1,
      items: [
        {
          status: "queued",
          progress: { completedFrames: 0, totalFrames: 10 },
          manifest: { id: "job-1", projectRevision: 7 },
        },
      ],
    });
    expect(() => enqueueRenderJob(state, input("job-1"))).toThrow("already contains");
    expect(() =>
      enqueueRenderJob(createRenderQueue(), { ...input("bad"), projectSnapshot: "{" }),
    ).toThrow("valid JSON");
    expect(() =>
      enqueueRenderJob(createRenderQueue(), { ...input("empty"), endFrameExclusive: 10 }),
    ).toThrow("empty frame range");
  });

  it("uses worker leases to reject stale progress and preserves monotonic frames", () => {
    let state = enqueueRenderJob(createRenderQueue(), input("job"));
    state = claimRenderJob(state, "job", "lease-1", new Date("2026-08-30T00:00:01Z"));
    state = markRenderJobRunning(state, "job", "lease-1");
    state = updateRenderProgress(state, "job", "lease-1", {
      completedFrames: 4,
      totalFrames: 10,
      elapsedMs: 100,
      estimatedRemainingMs: 150,
    });
    expect(state.items[0]?.progress.completedFrames).toBe(4);
    expect(() =>
      updateRenderProgress(state, "job", "stale", {
        completedFrames: 5,
        totalFrames: 10,
        elapsedMs: 120,
      }),
    ).toThrow("Stale worker lease");
    expect(() =>
      updateRenderProgress(state, "job", "lease-1", {
        completedFrames: 3,
        totalFrames: 10,
        elapsedMs: 130,
      }),
    ).toThrow("move backwards");
    expect(() =>
      updateRenderProgress(state, "job", "lease-1", {
        completedFrames: 4,
        totalFrames: 10,
        elapsedMs: 99,
      }),
    ).toThrow("elapsed time");
    state = completeRenderJob(state, "job", "lease-1", new Date("2026-08-30T00:00:02Z"));
    expect(state.items[0]).toMatchObject({
      status: "completed",
      progress: { completedFrames: 10, estimatedRemainingMs: 0 },
    });
  });

  it("roundtrips and strictly validates persisted queue state", () => {
    const state = enqueueRenderJob(createRenderQueue(), input("job"));
    expect(migrateRenderQueue(JSON.parse(serializeRenderQueue(state)))).toEqual(state);
    expect(migrateRenderQueue({ items: [] })).toEqual(createRenderQueue());
    expect(() => migrateRenderQueue({ schemaVersion: 99, items: [] })).toThrow("newer");
    expect(() =>
      migrateRenderQueue({
        ...state,
        items: [state.items[0], state.items[0]],
      }),
    ).toThrow("Duplicate render job");
  });

  it("invalidates interrupted worker leases without publishing partial output", () => {
    let state = enqueueRenderJob(createRenderQueue(), input("job"));
    state = claimRenderJob(state, "job", "dead-worker");
    state = markRenderJobRunning(state, "job", "dead-worker");
    state = updateRenderProgress(state, "job", "dead-worker", {
      completedFrames: 7,
      totalFrames: 10,
      elapsedMs: 700,
    });
    state = requestRenderPause(state, "job");
    state = acknowledgeRenderPaused(state, "job", "dead-worker");
    const recovered = recoverInterruptedRenderJobs(state, new Date("2026-08-30T00:01:00Z"));
    expect(recovered.items[0]).toMatchObject({
      status: "failed",
      workerLeaseId: undefined,
      finishedAt: "2026-08-30T00:01:00.000Z",
      progress: { completedFrames: 7 },
      error: { code: "render_host_interrupted" },
    });
    expect(recoverInterruptedRenderJobs(recovered)).toBe(recovered);
    const retried = retryRenderJob(recovered, "job");
    expect(retried.items[0]).toMatchObject({
      status: "queued",
      progress: { completedFrames: 0 },
      error: undefined,
    });
  });

  it("removes inactive jobs but never drops an active worker lease", () => {
    let state = enqueueRenderJob(createRenderQueue(), input("job"));
    const empty = removeRenderJob(state, "job");
    expect(empty.items).toEqual([]);
    expect(empty.revision).toBe(state.revision + 1);
    expect(() => removeRenderJob(empty, "job")).toThrow("Unknown render job");

    state = enqueueRenderJob(createRenderQueue(), input("active"));
    state = claimRenderJob(state, "active", "lease");
    expect(() => removeRenderJob(state, "active")).toThrow("cannot transition");
  });
});

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RenderQueueItem } from "../src/core/rendering/render-queue";
import {
  type RenderHostReport,
  type RenderQueueHostFactory,
  type RenderQueueHostHandle,
  RenderQueueManager,
} from "./render-queue-manager";
import { RenderQueueStore } from "./render-queue-store";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function manager() {
  const root = await mkdtemp(join(tmpdir(), "aster-render-manager-"));
  roots.push(root);
  const store = new RenderQueueStore(root);
  await store.initialize();
  const publish = vi.fn();
  return { manager: new RenderQueueManager(store, publish), publish };
}

interface FakeWorker extends RenderQueueHostHandle {
  controls: Array<"pause" | "resume" | "cancel">;
  disposed: boolean;
  item: RenderQueueItem;
  report: (event: RenderHostReport) => Promise<void>;
}

class FakeHostFactory implements RenderQueueHostFactory {
  readonly workers: FakeWorker[] = [];

  async launch(
    item: RenderQueueItem,
    leaseId: string,
    report: (event: RenderHostReport) => Promise<void>,
  ): Promise<RenderQueueHostHandle> {
    const worker: FakeWorker = {
      jobId: item.manifest.id,
      leaseId,
      item,
      report,
      controls: [],
      disposed: false,
      control(command) {
        this.controls.push(command);
      },
      dispose() {
        this.disposed = true;
      },
    };
    this.workers.push(worker);
    return worker;
  }
}

class GatedHostFactory extends FakeHostFactory {
  readonly started = deferred<void>();
  readonly release = deferred<void>();

  override async launch(
    item: RenderQueueItem,
    leaseId: string,
    report: (event: RenderHostReport) => Promise<void>,
  ): Promise<RenderQueueHostHandle> {
    const worker = await super.launch(item, leaseId, report);
    this.started.resolve(undefined);
    await this.release.promise;
    return worker;
  }
}

class GatedDisposeFactory extends FakeHostFactory {
  readonly disposalStarted = deferred<void>();
  readonly releaseDisposal = deferred<void>();

  override async launch(
    item: RenderQueueItem,
    leaseId: string,
    report: (event: RenderHostReport) => Promise<void>,
  ): Promise<RenderQueueHostHandle> {
    const worker = (await super.launch(item, leaseId, report)) as FakeWorker;
    let disposing = false;
    worker.dispose = async () => {
      // Mirrors the production worker: it marks itself disposed before awaiting cleanup, so a
      // duplicate call is idempotent but does not await the first call's in-flight resources.
      if (disposing) return;
      disposing = true;
      this.disposalStarted.resolve(undefined);
      await this.releaseDisposal.promise;
      worker.disposed = true;
    };
    return worker;
  }
}

const job = {
  id: "queued-job",
  compositionId: "composition",
  compositionName: "Main",
  projectRevision: 4,
  projectSnapshot: '{"schemaVersion":4}',
  width: 1280,
  height: 720,
  frameRate: { numerator: 30, denominator: 1 },
  startFrame: 0,
  endFrameExclusive: 30,
  outputs: [
    {
      id: "video",
      kind: "mp4",
      destination: "C:\\renders\\main.mp4",
      codec: "h264",
      bitrateMbps: 16,
      includeAudio: true,
    },
  ],
};

describe("RenderQueueManager", () => {
  it("acknowledges durable enqueue without waiting for render host preparation", async () => {
    const context = await manager();
    const hosts = new GatedHostFactory();
    await context.manager.startScheduler(hosts);
    let acknowledged = false;
    const enqueue = context.manager.enqueue(job).then(() => {
      acknowledged = true;
    });
    try {
      await hosts.started.promise;
      expect(context.publish).toHaveBeenCalled();
      expect(acknowledged).toBe(true);
    } finally {
      hosts.release.resolve(undefined);
      await enqueue;
      await context.manager.shutdown();
    }
  });

  it("rejects malformed input at the process boundary", async () => {
    const context = await manager();
    await expect(context.manager.enqueue({})).rejects.toThrow();
    await expect(context.manager.command({ type: "delete", jobId: "job" })).rejects.toThrow(
      "command type",
    );
    await expect(
      context.manager.command({ type: "reprioritize", jobId: "job", priority: 1.5 }),
    ).rejects.toThrow("priority");
    await expect(
      context.manager.report({
        type: "completed",
        jobId: "job",
        leaseId: "lease",
        unexpected: true,
      }),
    ).rejects.toThrow("unknown fields");
  });

  it("rejects stale leases and fails a crashed render host", async () => {
    const context = await manager();
    const hosts = new FakeHostFactory();
    await context.manager.enqueue(job);
    await context.manager.startScheduler(hosts);
    const worker = hosts.workers[0];

    await expect(
      context.manager.report({
        type: "prepared",
        jobId: worker.jobId,
        leaseId: "expired-lease",
      }),
    ).rejects.toThrow("Stale");
    await worker.report({
      type: "failed",
      jobId: worker.jobId,
      leaseId: worker.leaseId,
      error: { code: "render_host_crashed", message: "GPU process exited" },
    });

    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "failed",
      error: { code: "render_host_crashed" },
    });
    expect(context.manager.snapshot().items[0]).not.toHaveProperty("workerLeaseId");
  });

  it("retries immediately without letting the cancelled lease reject or block its replacement", async () => {
    const context = await manager();
    const hosts = new FakeHostFactory();
    await context.manager.enqueue({ ...job, id: "cancel-and-retry" });
    await context.manager.startScheduler(hosts, 1);
    const cancelled = hosts.workers[0];
    await cancelled.report({
      type: "prepared",
      jobId: cancelled.jobId,
      leaseId: cancelled.leaseId,
    });

    await context.manager.command({ type: "cancel", jobId: cancelled.jobId });
    await context.manager.command({ type: "retry", jobId: cancelled.jobId });
    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "queued",
      attempts: 1,
    });
    expect(context.manager.activeHostCount).toBe(1);
    expect(hosts.workers).toHaveLength(1);

    await expect(
      cancelled.report({
        type: "progress",
        jobId: cancelled.jobId,
        leaseId: cancelled.leaseId,
        progress: { completedFrames: 29, totalFrames: 30, elapsedMs: 900 },
      }),
    ).resolves.toBeUndefined();
    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "queued",
      attempts: 1,
      progress: { completedFrames: 0 },
    });

    await expect(
      cancelled.report({
        type: "cancelled",
        jobId: cancelled.jobId,
        leaseId: cancelled.leaseId,
      }),
    ).resolves.toBeUndefined();
    expect(cancelled.disposed).toBe(true);
    expect(hosts.workers).toHaveLength(2);
    expect(hosts.workers[1]?.leaseId).not.toBe(cancelled.leaseId);
    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "preparing",
      attempts: 2,
      workerLeaseId: hosts.workers[1]?.leaseId,
    });
  });

  it("never overwrites a draining lease with an immediate retry at parallel concurrency", async () => {
    const context = await manager();
    const hosts = new FakeHostFactory();
    await context.manager.enqueue({ ...job, id: "parallel-cancel-retry" });
    await context.manager.startScheduler(hosts, 2);
    const cancelled = hosts.workers[0];
    await cancelled.report({
      type: "prepared",
      jobId: cancelled.jobId,
      leaseId: cancelled.leaseId,
    });

    await context.manager.command({ type: "cancel", jobId: cancelled.jobId });
    await context.manager.command({ type: "retry", jobId: cancelled.jobId });

    expect(hosts.workers).toHaveLength(1);
    expect(context.manager.activeHostCount).toBe(1);
    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "queued",
      attempts: 1,
    });

    await cancelled.report({
      type: "cancelled",
      jobId: cancelled.jobId,
      leaseId: cancelled.leaseId,
    });

    expect(cancelled.disposed).toBe(true);
    expect(hosts.workers).toHaveLength(2);
    expect(hosts.workers[1]?.leaseId).not.toBe(cancelled.leaseId);
    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "preparing",
      attempts: 2,
      workerLeaseId: hosts.workers[1]?.leaseId,
    });
  });

  it("converges a pause-raced worker failure before cleanup and keeps terminal actions usable", async () => {
    const context = await manager();
    const hosts = new GatedDisposeFactory();
    await context.manager.enqueue({ ...job, id: "pause-raced-failure" });
    await context.manager.startScheduler(hosts);
    const worker = hosts.workers[0];
    await worker.report({ type: "prepared", jobId: worker.jobId, leaseId: worker.leaseId });
    await context.manager.command({ type: "pause", jobId: worker.jobId });
    expect(context.manager.snapshot().items[0]?.status).toBe("pauseRequested");

    const failure = worker.report({
      type: "failed",
      jobId: worker.jobId,
      leaseId: worker.leaseId,
      error: { code: "render_frame_failed", message: "GPU readback failed" },
    });
    await hosts.disposalStarted.promise;
    expect(context.manager.snapshot().items[0]).toMatchObject({
      status: "failed",
      error: { code: "render_frame_failed" },
    });

    await context.manager.command({ type: "cancel", jobId: worker.jobId });
    await context.manager.command({ type: "retry", jobId: worker.jobId });
    expect(context.manager.snapshot().items[0]?.status).toBe("queued");
    await context.manager.command({ type: "cancel", jobId: worker.jobId });
    await context.manager.command({ type: "remove", jobId: worker.jobId });
    expect(context.manager.snapshot().items).toEqual([]);

    hosts.releaseDisposal.resolve(undefined);
    await failure;
    expect(context.manager.activeHostCount).toBe(0);
  });

  it("keeps eight-slot cancel, retry, and remove churn bounded by live leases", async () => {
    const context = await manager();
    const hosts = new FakeHostFactory();
    for (let index = 0; index < 16; index += 1)
      await context.manager.enqueue({ ...job, id: `churn-${index.toString().padStart(2, "0")}` });
    await context.manager.startScheduler(hosts, 8);
    expect(hosts.workers).toHaveLength(8);

    const retiring = hosts.workers.slice(0, 4);
    await Promise.all(
      hosts.workers.map((worker) =>
        worker.report({ type: "prepared", jobId: worker.jobId, leaseId: worker.leaseId }),
      ),
    );
    for (const worker of retiring)
      await context.manager.command({ type: "cancel", jobId: worker.jobId });
    for (const worker of retiring.slice(0, 2))
      await context.manager.command({ type: "retry", jobId: worker.jobId });
    for (const worker of retiring.slice(2))
      await context.manager.command({ type: "remove", jobId: worker.jobId });

    expect(context.manager.activeHostCount).toBe(8);
    expect(hosts.workers).toHaveLength(8);
    await Promise.all(
      retiring.map((worker) =>
        worker.report({ type: "cancelled", jobId: worker.jobId, leaseId: worker.leaseId }),
      ),
    );

    expect(retiring.every((worker) => worker.disposed)).toBe(true);
    expect(context.manager.activeHostCount).toBe(8);
    expect(hosts.workers).toHaveLength(12);
    expect(context.manager.snapshot().items.map((item) => item.manifest.id)).not.toContain(
      retiring[2]?.jobId,
    );
    expect(context.manager.snapshot().items.map((item) => item.manifest.id)).not.toContain(
      retiring[3]?.jobId,
    );
    for (const worker of retiring.slice(0, 2)) {
      const replacement = hosts.workers.find(
        (candidate) => candidate.jobId === worker.jobId && candidate !== worker,
      );
      expect(replacement?.leaseId).toBeDefined();
      expect(replacement?.leaseId).not.toBe(worker.leaseId);
    }
  });

  it("still rejects an unsolicited cancelled report from an active lease", async () => {
    const context = await manager();
    const hosts = new FakeHostFactory();
    await context.manager.enqueue({ ...job, id: "unsolicited-cancel" });
    await context.manager.startScheduler(hosts, 1);
    const worker = hosts.workers[0];

    await expect(
      worker.report({ type: "cancelled", jobId: worker.jobId, leaseId: worker.leaseId }),
    ).rejects.toThrow("without a cancel request");
    expect(worker.disposed).toBe(false);
    expect(context.manager.activeHostCount).toBe(1);
  });

  it("marks cancellation before a host can synchronously acknowledge control", async () => {
    const context = await manager();
    const hosts = new FakeHostFactory();
    await context.manager.enqueue({ ...job, id: "synchronous-cancel" });
    await context.manager.startScheduler(hosts, 1);
    const worker = hosts.workers[0];
    await worker.report({ type: "prepared", jobId: worker.jobId, leaseId: worker.leaseId });
    worker.control = async (command) => {
      worker.controls.push(command);
      await worker.report({ type: "cancelled", jobId: worker.jobId, leaseId: worker.leaseId });
    };

    await expect(
      context.manager.command({ type: "cancel", jobId: worker.jobId }),
    ).resolves.toMatchObject({ items: [{ status: "cancelled" }] });
    expect(worker.controls).toEqual(["cancel"]);
    expect(worker.disposed).toBe(true);
    expect(context.manager.activeHostCount).toBe(0);
  });
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

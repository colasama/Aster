import {
  compositionFrameIndex,
  compositionFrameTime,
  previewTextureBudgetMb,
} from "../../core/rendering/frame-cache-policy";
import {
  type GpuMemoryBudgetMb,
  type GpuMemorySnapshot,
  resolveGpuMemoryBudget,
} from "../../core/rendering/gpu-memory-policy";
import {
  type DesktopNativePreview,
  type NativePreviewDescriptor,
  type NativePreviewSnapshot,
  PREVIEW_TERMINATED,
} from "../../core/rendering/native-preview-protocol";
import { previewFrameCache } from "../../core/rendering/preview-frame-cache";
import type { SceneObservation } from "../../core/rendering/scene-protocol";
import { getSceneGeneratorRegistryRevision } from "../../core/scene/scene-generator-registry";
import type { GpuDiagnostics, Project, RendererMetrics } from "../../core/types";
import { idleSlot, previewFramePlan } from "../frame-cache/preview-frame-plan";
import type { RawVideoFrame } from "../gpu/frame-readback";
import type { BeautyFrameRequest } from "../presentation/beauty-frame";
import { presentCachedPreview } from "./preview-cache";
import { NativePreviewCanvas } from "./preview-canvas";
import { continuesPreview, type PreviewGesture, type PreviewStream } from "./preview-continuity";
import { previewDocument } from "./preview-document";
import { sceneUpdate } from "./scene-update";

const memoryFailure = /GPU.*budget|budget.*GPU|out of memory/i;

export interface NativeViewOptions {
  visualization: string;
  selectedLayerId?: string;
  editingLayerId?: string;
  documentScope?: string;
  memoryBudgetMb: number;
  playing: boolean;
  gesture?: PreviewGesture;
  observe?: {
    ids: string[];
    pickBoxes: boolean;
    receive: (sample: SceneObservation) => void;
  };
}
interface Work {
  request: BeautyFrameRequest;
  options: NativeViewOptions;
}

/** Serial native evaluation with one replaceable foreground request and cancellable idle work. */
export class NativePreviewView {
  #id?: string;
  #ready?: NativePreviewDescriptor;
  #checkingFonts = false;
  #sample?: { ready: NativePreviewDescriptor; result: SceneObservation };
  #project?: Project;
  #key?: string;
  #residentKey?: string;
  #latest?: Work;
  #pump?: Promise<void>;
  #capturing?: Promise<unknown>;
  #disposed = false;
  #exclusive = false;
  #textureBudgetMb = 0;
  #disableTextures = false;
  #memoryPreference: GpuMemoryBudgetMb = "auto";
  #epoch = 0;
  #stream?: PreviewStream;
  #idleEpoch = 0;
  diagnostics: GpuDiagnostics = {
    available: true,
    adapter: "Rust preview",
    architecture: "native",
    description: "Rust GPU preview",
    maxTextureSize: 16384,
    timestampQueries: false,
  };
  private constructor(
    public canvas: NativePreviewCanvas,
    readonly api: DesktopNativePreview,
    readonly presented: (metrics: RendererMetrics, diagnostics: GpuDiagnostics) => void,
    readonly failed: (error: unknown) => void,
    readonly caretChanged: (layout: NativePreviewDescriptor["caretLayout"]) => void,
  ) {
    this.diagnostics.gpuMemory = canvas.memory;
  }

  setMemoryBudget(preference: GpuMemoryBudgetMb, memory?: GpuMemorySnapshot): void {
    this.#memoryPreference = preference;
    if (memory?.adapterKey === this.diagnostics.gpuMemory?.adapterKey)
      this.diagnostics.gpuMemory = memory;
  }

  get memoryBudgetMb(): number {
    return resolveGpuMemoryBudget(this.#memoryPreference, this.diagnostics.gpuMemory?.device);
  }

  static async create(
    canvas: HTMLCanvasElement,
    api: DesktopNativePreview,
    presented: (metrics: RendererMetrics, diagnostics: GpuDiagnostics) => void,
    failed: (error: unknown) => void,
    caretChanged: (layout: NativePreviewDescriptor["caretLayout"]) => void,
  ) {
    return new NativePreviewView(
      await NativePreviewCanvas.create(canvas, api),
      api,
      presented,
      failed,
      caretChanged,
    );
  }

  /** Check only the resident index generation. Re-admit the project on the next foreground frame. */
  async refreshFonts(): Promise<boolean> {
    const ready = this.#ready;
    const id = this.#id;
    if (
      !ready?.fontGeneration ||
      !id ||
      this.#checkingFonts ||
      this.#disposed ||
      this.#exclusive ||
      this.#capturing
    )
      return false;
    this.#checkingFonts = true;
    try {
      const generation = await this.api.fontGeneration(id);
      if (
        this.#disposed ||
        this.#ready !== ready ||
        this.#id !== id ||
        generation === ready.fontGeneration
      )
        return false;
      this.#key = undefined;
      this.#epoch++;
      this.stopIdle();
      previewFrameCache.clear();
      return true;
    } finally {
      this.#checkingFonts = false;
    }
  }

  queue(request: BeautyFrameRequest, options: NativeViewOptions): void {
    if (this.#disposed) return;
    this.#latest = { request, options };
    // Work is serial. A compatible edit may finish while the newest input replaces the queue.
    const stream: PreviewStream = {
      gesture: options.playing ? { kind: "playback", id: request.project } : options.gesture,
      output: this.#outputKey(this.#latest),
      snapshot: request.snapshot,
      time: request.time,
      project: request.project,
    };
    if (!continuesPreview(this.#stream, stream)) this.#epoch++;
    this.#stream = stream;
    this.#idleEpoch++;
    if (this.#pump || this.#capturing || this.#exclusive) return;
    this.#pump = this.#run()
      .catch(this.failed)
      .finally(() => {
        this.#pump = undefined;
        if (this.#latest && !this.#disposed && !this.#exclusive && !this.#capturing)
          this.queue(this.#latest.request, this.#latest.options);
      });
  }

  async #run(): Promise<void> {
    while (this.#latest && !this.#disposed && !this.#exclusive && !this.#capturing) {
      const work = this.#latest;
      this.#latest = undefined;
      const epoch = this.#epoch;
      const idleEpoch = this.#idleEpoch;
      await this.#render(work, () => !this.#disposed && this.#epoch === epoch, true);
      if (
        this.#latest ||
        this.#disposed ||
        epoch !== this.#epoch ||
        work.options.playing ||
        work.options.gesture
      )
        continue;
      if (work.options.observe)
        void this.#observe(work.request, work.options.observe, epoch).catch((error) => {
          if (!this.#disposed && epoch === this.#epoch) this.failed(error);
        });
      if (work.options.visualization === "beauty") await this.#prerender(work, idleEpoch);
    }
  }

  // Query after presentation. A selection change can reuse the pick boxes of
  // the same admitted frame, without delaying playback or drag previews.
  async #observe(
    request: BeautyFrameRequest,
    observe: NonNullable<NativeViewOptions["observe"]>,
    epoch: number,
  ) {
    const id = this.#id;
    const ready = this.#ready;
    if (!id || !ready) return;
    const { time, composition } = request;
    const boxes =
      this.#sample?.ready === ready && this.#sample.result.time === time
        ? this.#sample.result.pickBoxes
        : undefined;
    const sample = await this.api.query(id, {
      generation: ready.generation,
      time,
      compositionId: composition.id,
      ids: observe.ids,
      pickBoxes: observe.pickBoxes && !boxes,
    });
    if (
      !sample ||
      this.#disposed ||
      epoch !== this.#epoch ||
      this.#ready !== ready ||
      this.#id !== id ||
      sample.generation !== ready.generation ||
      sample.revision !== ready.source.revision ||
      sample.composition_id !== composition.id ||
      sample.time !== time
    )
      return;
    const result = boxes ? { ...sample, pickBoxes: boxes } : sample;
    this.#sample = { ready, result };
    observe.receive(result);
  }

  #cacheBudget({ request, options }: Work): number {
    return this.#disableTextures || options.visualization !== "beauty"
      ? 0
      : previewTextureBudgetMb(
          request.target.width,
          request.target.height,
          options.memoryBudgetMb,
          previewFrameCache.usage().budgetBytes,
        );
  }

  #configuration(work: Work): string {
    return JSON.stringify([work.request.snapshot, this.#outputKey(work)]);
  }

  #outputKey({ request, options }: Work, purpose: "frame" | "resident" = "frame"): string {
    return JSON.stringify([
      request.composition.id,
      request.target,
      request.antiAliasing,
      options.visualization,
      purpose === "frame" ? options.editingLayerId : undefined,
      options.visualization === "beauty" ? undefined : options.selectedLayerId,
      options.memoryBudgetMb,
      this.#cacheBudget({ request, options }),
      getSceneGeneratorRegistryRevision(),
    ]);
  }

  async #ensure({ request, options }: Work): Promise<void> {
    const key = this.#configuration({ request, options });
    if (this.#project === request.project && this.#key === key) return;
    previewFrameCache.releaseDevice(this.canvas.device);
    this.#textureBudgetMb = this.#cacheBudget({ request, options });
    const residentKey = JSON.stringify([
      options.documentScope ?? request.snapshot.snapshotScope,
      this.#outputKey({ request, options }, "resident"),
    ]);
    const update =
      this.#key && this.#residentKey === residentKey && this.#ready && this.#project
        ? sceneUpdate(
            this.#project,
            request.project,
            this.#ready,
            this.#ready.source.revision + 1,
            options.editingLayerId,
            options.visualization === "beauty" ? undefined : options.selectedLayerId,
          )
        : undefined;
    const changed = this.#id && update ? await this.api.applyChanges(this.#id, update) : undefined;
    const opened =
      this.#id && changed
        ? { id: this.#id, ready: changed }
        : await this.#admit({ request, options });
    this.#residentKey = residentKey;
    this.#id = opened.id;
    if (this.#disposed) {
      await this.api.close(opened.id);
      this.#id = undefined;
      return;
    }
    if (opened.ready.caretLayout && opened.ready.caretLayout.layerId !== options.editingLayerId)
      throw new Error("Native preview returned a caret for a different layer");
    this.canvas.bind(opened.id, opened.ready);
    if (this.#ready?.fontGeneration && opened.ready.fontGeneration !== this.#ready.fontGeneration)
      previewFrameCache.clear();
    this.#ready = opened.ready;
    this.#key = key;
    this.#project = request.project;
    this.diagnostics = {
      ...this.diagnostics,
      adapter: String(opened.ready.adapter.name ?? "Rust GPU"),
    };
  }

  async #admit({ request, options }: Work) {
    const snapshot: NativePreviewSnapshot = {
      // One native revision sequence spans document edits, temporary drafts and cancellation.
      // Logical snapshot identities stay separate in the frame cache and selection callbacks.
      snapshotScope: `preview:${crypto.randomUUID()}`,
      projectRevision: request.snapshot.projectRevision,
      ...(await previewDocument(request.project, request.composition.id)),
      compositionId: request.composition.id,
      width: request.target.width,
      height: request.target.height,
      time: request.time,
      antiAliasing: request.antiAliasing,
      visualization: options.visualization,
      editingLayerId: options.editingLayerId,
      selectedLayerId: options.visualization === "beauty" ? undefined : options.selectedLayerId,
      memoryBudgetMb: options.memoryBudgetMb - this.#textureBudgetMb,
    };
    return this.#id
      ? { id: this.#id, ready: await this.api.replace(this.#id, snapshot) }
      : await this.api.open(snapshot);
  }

  async #render(work: Work, current: () => boolean, display: boolean): Promise<void> {
    return this.#withRecovery(() => this.#renderFrame(work, current, display), current);
  }

  async #renderFrame(work: Work, current: () => boolean, display: boolean): Promise<void> {
    const started = performance.now();
    await this.#ensure(work);
    if (!current()) return;
    if (display) this.caretChanged(this.#ready?.caretLayout);
    const plan = previewFramePlan(work.request),
      scope = `native:${plan.scope}:${this.#key}`;
    const cacheable =
      !work.options.gesture &&
      work.options.visualization === "beauty" &&
      previewFrameCache.enabled &&
      plan.frame >= 0 &&
      (work.options.playing || plan.onFrame);
    if (cacheable) {
      const presented = await presentCachedPreview(
        this.canvas,
        previewFrameCache,
        { ...plan, scope },
        work.request.target,
        this.#textureBudgetMb,
        current,
        display,
      );
      if (display && current() && presented)
        this.presented(
          this.#metrics(
            work,
            started,
            presented.result?.render_and_share_ms ?? 0,
            presented.hit ? 1 : 0,
          ),
          this.diagnostics,
        );
      return;
    }
    const result = await this.canvas.present(work.request.time, false, current, display);
    if (display && current() && !result.skipped)
      this.presented(this.#metrics(work, started, result.render_and_share_ms, 0), this.diagnostics);
  }

  /** Retry a failed transport once; invalid input and pixel-identity failures remain fatal. */
  async #withRecovery<T>(operation: () => Promise<T>, current: () => boolean): Promise<T> {
    let restarted = false;
    if (this.canvas.loss && !this.#disposed) {
      await this.#restart();
      restarted = true;
    }
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (this.#disposed) throw error;
        const message = String(error);
        const reclaim = this.#textureBudgetMb > 0 && memoryFailure.test(message);
        const retry =
          !restarted &&
          current() &&
          (reclaim || this.canvas.loss || /Native preview exited \(|\bEPIPE\b/.test(message));
        if (!retry && !message.includes(PREVIEW_TERMINATED)) throw error;
        if (reclaim) this.#disableTextures = true;
        await this.#restart();
        if (!retry || this.#disposed || !current()) throw error;
        restarted = true;
      }
    }
  }

  async #restart(): Promise<void> {
    const id = this.#id;
    this.#id = undefined;
    previewFrameCache.releaseDevice(this.canvas.device);
    this.#key = undefined;
    this.#ready = undefined;
    this.#sample = undefined;
    this.#project = undefined;
    if (id) {
      try {
        await this.api.close(id);
      } catch (error) {
        // Closing a failed producer can report its original failure after retiring the store.
        if (
          !String(error).includes(PREVIEW_TERMINATED) &&
          !(this.#disableTextures && memoryFailure.test(String(error)))
        )
          throw error;
      }
    }
    if (this.canvas.loss && !this.#disposed) {
      const element = this.canvas.canvas;
      this.canvas.dispose();
      const replacement = await NativePreviewCanvas.create(element, this.api);
      if (this.#disposed) {
        replacement.dispose();
        throw new Error("Native preview closed during device recovery");
      }
      this.canvas = replacement;
      this.diagnostics.gpuMemory = replacement.memory;
    }
  }

  #metrics(work: Work, started: number, nativeMs: number, cacheHitRate: number): RendererMetrics {
    const elapsed = performance.now() - started;
    const gpuBytes = previewFrameCache.usage().gpuBytes;
    const metrics: RendererMetrics = {
      fps: 1000 / Math.max(0.001, elapsed),
      frameMs: elapsed,
      cpuMs: nativeMs,
      drawCalls: 0,
      passCount: 0,
      dirtyNodes: 0,
      cacheHitRate,
      estimatedVramMb:
        (work.request.target.width * work.request.target.height * 12 + gpuBytes) / 1048576,
      transientTextureCount: 3,
      memoryBudgetMb: work.options.memoryBudgetMb,
    };
    return metrics;
  }

  /** The exclusive editor benchmark measures evaluation and GPU presentation without cache hits. */
  async presentUncached(
    request: BeautyFrameRequest,
    memoryBudgetMb: number,
  ): Promise<RendererMetrics> {
    if (this.#disposed || this.#capturing) throw new Error("Native preview is closed or capturing");
    this.stopIdle();
    await this.#pump;
    const started = performance.now();
    const work = { request, options: { visualization: "beauty", memoryBudgetMb, playing: false } };
    const result = await this.#withRecovery(
      async () => {
        await this.#ensure(work);
        return this.canvas.present(request.time, false, () => !this.#disposed, true);
      },
      () => !this.#disposed,
    );
    if (result.skipped) throw new Error("Native benchmark presentation cancelled");
    // Match the TS benchmark: return metrics without publishing editor UI or mirror updates.
    return this.#metrics(work, started, result.render_and_share_ms, 0);
  }

  async beginExclusive(): Promise<void> {
    if (this.#disposed || this.#capturing || this.#exclusive)
      throw new Error("Native preview cannot enter an exclusive session");
    this.#exclusive = true;
    this.#latest = undefined;
    this.#epoch++;
    this.stopIdle();
    await this.#pump;
  }

  endExclusive(): void {
    this.#exclusive = false;
    if (this.#latest && !this.#disposed) this.queue(this.#latest.request, this.#latest.options);
  }

  async #prerender(work: Work, epoch: number): Promise<void> {
    if (!previewFrameCache.enabled) return;
    const plan = previewFramePlan(work.request);
    if (!plan.onFrame) return;
    const current = () =>
      !this.#disposed && !this.#exclusive && !this.#latest && epoch === this.#idleEpoch;
    const rate = work.request.composition.frameRate,
      area = work.request.composition.workArea;
    const first = Math.max(0, compositionFrameIndex(area.start, rate));
    const last = Math.max(
      first,
      Math.ceil((area.end * rate.numerator) / rate.denominator - 1e-6) - 1,
    );
    let remaining =
      Math.floor(
        previewFrameCache.usage().budgetBytes /
          (work.request.target.width * work.request.target.height * 4),
      ) - 2;
    // Iterate only the budgeted window; a long composition must not allocate its full frame list.
    const tailStart = Math.max(first, plan.frame + 1);
    const tailCount = Math.max(0, last - tailStart + 1);
    const headCount = Math.max(0, Math.min(plan.frame, last + 1) - first);
    for (let index = 0; index < tailCount + headCount && remaining-- > 0; index++) {
      if (!current()) return;
      const frame = index < tailCount ? tailStart + index : first + index - tailCount;
      await idleSlot();
      if (!current()) return;
      await this.#render(
        { ...work, request: { ...work.request, time: compositionFrameTime(frame, rate) } },
        current,
        false,
      );
    }
  }

  /** Explicit captures read the native render target without touching a display surface. */
  #pixels(request: BeautyFrameRequest, options: NativeViewOptions, format: "rgba" | "png") {
    return this.#capture(() =>
      this.#withRecovery(
        async () => {
          await this.#ensure({ request, options });
          const id = this.#id;
          const ready = this.#ready;
          if (!id || !ready || this.#disposed) throw new Error("Native capture is not ready");
          const payload = await this.api.capture(id, ready.generation, request.time, format);
          if (this.#disposed || this.#id !== id || this.#ready !== ready)
            throw new Error("Native capture was cancelled");
          return payload;
        },
        () => !this.#disposed,
      ),
    );
  }

  async readback(
    request: BeautyFrameRequest,
    memoryBudgetMb: number,
    destination?: ArrayBuffer,
  ): Promise<RawVideoFrame> {
    const data = await this.#pixels(
      request,
      { visualization: "beauty", memoryBudgetMb, playing: false },
      "rgba",
    );
    if (
      data.byteLength !== request.target.width * request.target.height * 4 ||
      (destination && destination.byteLength !== data.byteLength)
    )
      throw new Error("Native capture size differs");
    if (destination) new Uint8Array(destination).set(data);
    return {
      pixels:
        destination ??
        (data.byteOffset === 0 && data.buffer.byteLength === data.byteLength
          ? data.buffer
          : data.slice().buffer),
      pixelFormat: "rgba",
    };
  }

  async snapshot(request: BeautyFrameRequest, options: NativeViewOptions): Promise<Blob> {
    const png = await this.#pixels(request, options, "png");
    return new Blob([png], { type: "image/png" });
  }

  #capture<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#disposed || this.#capturing || this.#exclusive)
      return Promise.reject(new Error("Native capture is closed or busy"));
    this.stopIdle();
    const pending = (async () => {
      await this.#pump;
      if (this.#disposed) throw new Error("Native preview is closed");
      return operation();
    })().finally(() => {
      this.#capturing = undefined;
      if (this.#latest && !this.#disposed) this.queue(this.#latest.request, this.#latest.options);
    });
    this.#capturing = pending;
    return pending;
  }

  async settled(): Promise<void> {
    await this.#pump;
  }

  stopIdle(): void {
    this.#idleEpoch++;
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    this.#latest = undefined;
    this.#epoch++;
    this.#idleEpoch++;
    await this.#pump;
    await this.#capturing?.catch(() => undefined);
    this.canvas.dispose();
    if (this.#id) {
      const id = this.#id;
      this.#id = undefined;
      await this.api.close(id);
    }
  }
}

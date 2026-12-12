import type { Layer } from "../../core/types";
import { readRasterBounds } from "../frame-plan/raster-sample";
import type { FrameHeaderSlice } from "../frame-plan/types";
import type { TextMotionBlurPlan } from "../text/text-motion-blur-plan";
import { TextMotionBlurRasterCache } from "../text/text-motion-blur-raster-cache";
import { acquireTextRaster } from "../text/text-raster-acquisition";
import { MediaBindingLease } from "./media-binding-lease";
import { MediaGpuRegistry } from "./media-gpu-registry";
import { destroyMediaResource, type MediaResource, sweepMediaResources } from "./media-resource";
import { uploadTextRaster } from "./text-raster-upload";

/** Text textures retained by the native raster service across frame requests. */
export class TextTextureCache {
  readonly #resources = new Map<string, MediaResource>();
  readonly #gpuRegistry = new MediaGpuRegistry();
  #frameBindings?: MediaBindingLease;
  #textMotionBlur?: TextMotionBlurRasterCache;

  constructor(
    private readonly device: GPUDevice,
    private readonly layout: GPUBindGroupLayout,
    private readonly sampler: GPUSampler,
  ) {}

  destroy(): void {
    this.abortFrame();
    for (const resource of this.#resources.values()) destroyMediaResource(resource);
    this.#resources.clear();
    this.#gpuRegistry.destroy();
    this.#textMotionBlur?.destroy();
  }

  acquireFrameBindings(instanceIds: ReadonlySet<string>, scope: string): MediaBindingLease {
    if (this.#frameBindings) throw new Error("Text frame is already bound");
    const entries = [...instanceIds].map((instanceId) => {
      const resource = this.#resources.get(instanceId);
      return { instanceId, resource, binding: resource?.bindGroup };
    });
    this.#frameBindings = new MediaBindingLease(
      [...entries, ...(this.#textMotionBlur?.frameEntries() ?? [])],
      scope,
      this.#gpuRegistry,
    );
    return this.#frameBindings;
  }

  beginFrame(): void {
    this.#textMotionBlur?.beginFrame();
  }

  encode(encoder: GPUCommandEncoder, header: FrameHeaderSlice) {
    if (!this.#frameBindings) throw new Error("Missing text frame bindings");
    return this.#textMotionBlur?.encode(encoder, header, this.#frameBindings) ?? [];
  }

  submitted(): void {
    const bindings = this.#frameBindings;
    this.#frameBindings = undefined;
    if (bindings?.hasOwners) {
      void this.device.queue.onSubmittedWorkDone().then(
        () => bindings.release(),
        () => bindings.release(),
      );
    } else bindings?.release();
    this.#textMotionBlur?.submitted();
  }

  abortFrame(): void {
    this.#frameBindings?.release();
    this.#frameBindings = undefined;
    this.#textMotionBlur?.abortSubmission();
  }

  sweep(activeInstanceIds: ReadonlySet<string>): void {
    sweepMediaResources(this.#resources, activeInstanceIds);
    this.#textMotionBlur?.sweep(activeInstanceIds);
  }

  textBounds(instanceId: string) {
    const resource = this.#resources.get(instanceId);
    const sample = resource?.mediaIdentity?.sample;
    return sample?.kind === "raster" ? readRasterBounds(sample) : resource?.textBounds;
  }

  snapshotTextBounds() {
    return new Map(
      [...this.#resources].flatMap(([id, resource]) => {
        const bounds = resource.kind === "text" ? this.textBounds(id) : undefined;
        return bounds ? [[id, { ...bounds }] as const] : [];
      }),
    );
  }

  prepareText(
    layer: Layer,
    instanceId: string,
    localTime: number,
    frameRate: number,
    resolutionScale = 1,
    motionBlur?: TextMotionBlurPlan,
  ): void {
    const existing = this.#resources.get(instanceId);
    if (motionBlur) {
      this.#textMotionBlur ??= new TextMotionBlurRasterCache(
        this.device,
        this.layout,
        this.sampler,
      );
      const temporal = this.#textMotionBlur.prepare(layer, instanceId, motionBlur, resolutionScale);

      if (existing === temporal) return;
      destroyMediaResource(existing);
      this.#resources.set(instanceId, temporal);
      return;
    }
    this.#textMotionBlur?.delete(instanceId);

    const prepared = acquireTextRaster(
      layer,
      localTime,
      frameRate,
      resolutionScale,
      Math.min(8_192, this.device.limits.maxTextureDimension2D),
      existing?.kind === "text"
        ? {
            source: existing.source,
            signature: existing.textSignature,
            hasPixels: existing.texture !== undefined,
          }
        : undefined,
    );
    const resource = uploadTextRaster(prepared, existing, {
      device: this.device,
      textureLabel: `GPU text cache · ${layer.name}`,
      sourceId: layer.id,
      createBindGroup: (texture) =>
        this.#createBindGroup(texture, `GPU text resources · ${layer.id}`),
    });
    this.#resources.set(instanceId, resource);
  }

  #createBindGroup(texture: GPUTexture, label: string): GPUBindGroup {
    return this.device.createBindGroup({
      label,
      layout: this.layout,
      entries: [
        { binding: 0, resource: texture.createView() },
        { binding: 1, resource: this.sampler },
      ],
    });
  }
}

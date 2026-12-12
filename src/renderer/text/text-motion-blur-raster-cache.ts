import type { Layer } from "../../core/types";
import { requirePlan } from "../frame-plan/canonical";
import type { FrameHeaderSlice } from "../frame-plan/types";
import { validateFrameHeader } from "../frame-plan/validation";
import type { MediaBindingEntry } from "../media/media-binding-lease";
import { MediaBindingLease } from "../media/media-binding-lease";
import { preparedRasterIdentity } from "../media/media-frame-identity";
import {
  destroyMediaResource,
  type MediaResource,
  mediaResourcePinned,
  mediaResourceRetired,
} from "../media/media-resource";
import { TemporalTextPipelines } from "./temporal-text-pipelines";
import {
  buildTemporalTextPassPlan,
  executeTemporalTextPassPlan,
  type TemporalTextPassPlan,
} from "./text-motion-blur-pass-plan";
import type { TextMotionBlurPlan } from "./text-motion-blur-plan";
import {
  acquireTemporalTextRasters,
  planTemporalTextRaster,
} from "./text-motion-blur-raster-acquisition";
import { uploadTemporalTextRasters } from "./text-motion-blur-raster-upload";
import type { TextRasterBounds } from "./text-raster-bounds";

export const MAX_TEXT_MOTION_BLUR_TRANSIENT_BYTES = 384 * 1024 * 1024;
export const MAX_TEXT_MOTION_BLUR_RESIDENT_BYTES = 384 * 1024 * 1024;
export const MAX_TEXT_MOTION_BLUR_CACHE_ENTRIES = 64;

interface TextMotionBlurEntry {
  resource: MediaResource;
  bounds: TextRasterBounds;
  bindGroup: GPUBindGroup;
  source: string;
  textureBytes: number;
  transientBytes: number;

  boundsSource: string;
  instanceId: string;
  width: number;
  height: number;
  output: GPUTexture;
  accumulation?: GPUTexture;

  sampleResources: MediaResource[];
  sampleWeights: number[];
  passLease?: MediaBindingLease;
  resolveBindGroup?: GPUBindGroup;
  weights?: GPUBuffer;
  encoded: boolean;
  frame: number;
}

/**
 * GPU temporal accumulator for glyph pixels. Sample/accumulation textures live only until the
 * frame submission; the resolved straight-alpha sRGB texture remains as the current generation.
 */
export class TextMotionBlurRasterCache {
  readonly #device: GPUDevice;
  readonly #mediaLayout: GPUBindGroupLayout;
  readonly #mediaSampler: GPUSampler;
  readonly #sampleLayout: GPUBindGroupLayout;
  readonly #resolveLayout: GPUBindGroupLayout;
  readonly #accumulatePipeline: GPURenderPipeline;
  readonly #resolvePipeline: GPURenderPipeline;
  readonly #entries = new Map<string, TextMotionBlurEntry>();
  readonly #outputs = new Set<MediaResource>();
  #frame = 0;
  #transientBytes = 0;
  #destroyed = false;

  constructor(device: GPUDevice, mediaLayout: GPUBindGroupLayout, mediaSampler: GPUSampler) {
    this.#device = device;
    this.#mediaLayout = mediaLayout;
    this.#mediaSampler = mediaSampler;
    const pipelines = new TemporalTextPipelines(device);
    this.#sampleLayout = pipelines.sampleLayout;
    this.#resolveLayout = pipelines.resolveLayout;
    this.#accumulatePipeline = pipelines.accumulatePipeline;
    this.#resolvePipeline = pipelines.resolvePipeline;
  }

  beginFrame(): void {
    if (!this.#destroyed) {
      this.#frame += 1;
    }
  }

  prepare(
    layer: Layer,
    instanceId: string,
    plan: TextMotionBlurPlan,
    resolutionScale: number,
  ): MediaResource {
    if (this.#destroyed) throw new Error("Text motion-blur raster cache is destroyed");
    const maximumDimension = Math.min(8_192, this.#device.limits.maxTextureDimension2D);
    const existing = this.#entries.get(instanceId);
    const availableTransient = Math.max(
      0,
      MAX_TEXT_MOTION_BLUR_TRANSIENT_BYTES - this.#transientBytes + (existing?.transientBytes ?? 0),
    );
    const availableResident = Math.max(
      0,
      MAX_TEXT_MOTION_BLUR_RESIDENT_BYTES - this.#residentBytes(),
    );
    let prepared = planTemporalTextRaster(
      layer,
      plan,
      resolutionScale,
      maximumDimension,
      availableTransient,
      availableResident +
        (existing && !mediaResourceRetired(existing.resource) ? existing.textureBytes : 0),
      existing,
    );
    // An unchanged pinned generation needs no allocation; a replacement must budget both outputs.
    if (
      existing &&
      mediaResourcePinned(existing.resource) &&
      (existing.source !== prepared.source || !existing.accumulation)
    )
      prepared = planTemporalTextRaster(
        layer,
        plan,
        resolutionScale,
        maximumDimension,
        availableTransient,
        availableResident,
        prepared,
      );
    const { bounds, boundsSource, source, scale: scalePlan } = prepared;
    const { width, height, pixelBytes } = scalePlan;
    if (
      existing?.source === source &&
      !mediaResourceRetired(existing.resource) &&
      existing.accumulation
    ) {
      existing.frame = this.#frame;
      this.#entries.delete(instanceId);
      this.#entries.set(instanceId, existing);
      return existing.resource;
    }
    const reuseOutput =
      existing?.width === width &&
      existing.height === height &&
      !mediaResourcePinned(existing.resource) &&
      !mediaResourceRetired(existing.resource);
    if (
      existing &&
      (existing.encoded || (existing.transientBytes > 0 && mediaResourcePinned(existing.resource)))
    )
      throw new Error("Temporal text generation must be submitted or aborted before replacement");
    const acquired = acquireTemporalTextRasters(layer, prepared, maximumDimension);
    if (existing) {
      if (reuseOutput) this.#destroyTransients(existing);
      else this.#delete(instanceId, existing);
    }
    if (!reuseOutput && !this.#reserveEntry(pixelBytes))
      throw new Error("Temporal text outputs exceed the bounded GPU resident budget");

    const uploaded = uploadTemporalTextRasters(acquired, {
      device: this.#device,
      sampleLayout: this.#sampleLayout,
      resolveLayout: this.#resolveLayout,
      mediaLayout: this.#mediaLayout,
      mediaSampler: this.#mediaSampler,
      reuse: reuseOutput ? existing : undefined,
    });
    const { transientBytes } = uploaded;
    const mediaIdentity = preparedRasterIdentity(prepared.sourceId, "text", source, bounds);
    const resource: MediaResource = reuseOutput ? existing.resource : { kind: "text", source };
    Object.assign(resource, {
      source,
      mediaIdentity,
      bindingGeneration: JSON.stringify([mediaIdentity, width, height]),
      texture: uploaded.output,
      bindGroup: uploaded.bindGroup,
      textureWidth: width,
      textureHeight: height,
      textureBytes: pixelBytes,
      textBounds: { ...bounds },
    });
    this.#outputs.add(resource);
    const entry: TextMotionBlurEntry = {
      resource,
      bounds,
      boundsSource,
      instanceId,
      width,
      height,
      source,
      ...uploaded,
      textureBytes: pixelBytes,
      transientBytes,

      encoded: false,
      frame: this.#frame,
    };
    this.#entries.delete(instanceId);
    this.#entries.set(instanceId, entry);
    this.#transientBytes += transientBytes;
    return resource;
  }

  /** Register transient inputs with the same frame lease that owns their resolved outputs. */
  frameEntries(): MediaBindingEntry[] {
    return [...this.#entries.values()]
      .filter((entry) => !entry.encoded && entry.accumulation)
      .flatMap((entry) => [
        {
          instanceId: temporalEntryId(entry.instanceId, "output"),
          resource: entry.resource,
          binding: entry.bindGroup,
        },
        ...entry.sampleResources.map((resource, index) => ({
          instanceId: temporalEntryId(entry.instanceId, `sample:${index}`),
          resource,
          binding: resource.bindGroup,
        })),
      ]);
  }

  encode(
    encoder: GPUCommandEncoder,
    header: FrameHeaderSlice,
    bindings: MediaBindingLease,
  ): TemporalTextPassPlan[] {
    const pending = [...this.#entries.values()].filter(
      (entry) => !entry.encoded && entry.accumulation && entry.resolveBindGroup,
    );
    if (!pending.length) return [];
    validateFrameHeader(header);
    // Plan once from the frame lease. Aliased outputs share a descriptor, but each physical
    // target must be resolved through its own binding lease.
    const plans = new Map<string, TemporalTextPassPlan>();
    for (const entry of pending) {
      const plan = buildTemporalTextPassPlan(entry.width, entry.height, entry.sampleWeights, {
        hashFor: (id) => bindings.hashFor(temporalEntryId(entry.instanceId, id)),
      });
      plans.set(plan.output, plan);
    }
    for (const entry of pending) {
      if (!entry.accumulation || !entry.resolveBindGroup) continue;
      const lease = new MediaBindingLease(
        [
          { instanceId: "output", resource: entry.resource, binding: entry.bindGroup },
          ...entry.sampleResources.map((resource, index) => ({
            instanceId: `sample:${index}`,
            resource,
            binding: resource.bindGroup,
          })),
        ],
        header.snapshot_scope,
      );
      try {
        const output = lease.hashFor("output");
        const plan = output && plans.get(output);
        requirePlan(plan, "resource_generation_mismatch", "Temporal output differs from its frame");
        executeTemporalTextPassPlan(plan, lease, encoder, {
          queue: this.#device.queue,
          width: entry.width,
          height: entry.height,
          output: entry.output,
          outputBinding: entry.bindGroup,
          accumulation: entry.accumulation,
          weights: entry.weights,
          resolveBinding: entry.resolveBindGroup,
          accumulatePipeline: this.#accumulatePipeline,
          resolvePipeline: this.#resolvePipeline,
        });
        entry.passLease = lease;
      } catch (error) {
        lease.release();
        throw error;
      }
      entry.encoded = true;
    }
    return [...plans.values()];
  }

  /** Releases command-buffer inputs after submit; the resolved output generation stays cached. */
  submitted(): void {
    if (this.#destroyed) return;
    for (const entry of this.#entries.values()) {
      if (!entry.encoded || entry.transientBytes === 0) continue;
      this.#destroyTransients(entry);
      entry.encoded = false;
    }
  }

  /** Drops generations whose command buffer was encoded but never submitted. */
  abortSubmission(): void {
    if (this.#destroyed) return;
    for (const [instanceId, entry] of [...this.#entries]) {
      if (entry.transientBytes === 0) continue;
      this.#delete(instanceId, entry);
    }
  }

  sweep(activeInstanceIds: ReadonlySet<string>): void {
    for (const [instanceId, entry] of this.#entries) {
      if (activeInstanceIds.has(instanceId)) continue;
      this.#delete(instanceId, entry);
    }
  }

  delete(instanceId: string): void {
    const entry = this.#entries.get(instanceId);
    if (entry) this.#delete(instanceId, entry);
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    for (const entry of this.#entries.values()) this.#destroyEntry(entry);
    this.#entries.clear();
    this.#outputs.clear();
    this.#transientBytes = 0;
  }

  #reserveEntry(requiredBytes: number): boolean {
    while (
      this.#entries.size >= MAX_TEXT_MOTION_BLUR_CACHE_ENTRIES ||
      this.#residentBytes() + requiredBytes > MAX_TEXT_MOTION_BLUR_RESIDENT_BYTES
    ) {
      let oldest: [string, TextMotionBlurEntry] | undefined;
      for (const candidate of this.#entries) {
        if (candidate[1].frame >= this.#frame) continue;
        oldest = candidate;
        break;
      }
      if (!oldest) return false;
      this.#delete(oldest[0], oldest[1]);
    }
    return true;
  }

  #delete(instanceId: string, entry: TextMotionBlurEntry): void {
    if (this.#entries.get(instanceId) !== entry) return;
    this.#entries.delete(instanceId);
    this.#destroyEntry(entry);
  }

  #destroyEntry(entry: TextMotionBlurEntry): void {
    this.#destroyTransients(entry);
    destroyMediaResource(entry.resource);
    if (!mediaResourcePinned(entry.resource)) this.#outputs.delete(entry.resource);
  }

  #residentBytes(): number {
    let bytes = 0;
    for (const owner of this.#outputs) {
      if (mediaResourceRetired(owner) && !mediaResourcePinned(owner)) this.#outputs.delete(owner);
      else bytes += owner.textureBytes ?? 0;
    }
    return bytes;
  }

  #destroyTransients(entry: TextMotionBlurEntry): void {
    for (const resource of entry.sampleResources) destroyMediaResource(resource);
    entry.passLease?.release();
    entry.passLease = undefined;
    entry.sampleResources = [];
    entry.sampleWeights = [];

    entry.accumulation?.destroy();
    entry.accumulation = undefined;
    entry.resolveBindGroup = undefined;
    entry.weights?.destroy();
    entry.weights = undefined;
    this.#transientBytes = Math.max(0, this.#transientBytes - entry.transientBytes);
    entry.transientBytes = 0;
  }
}

function temporalEntryId(instanceId: string, slot: string): string {
  return JSON.stringify(["temporal-text-input", instanceId, slot]);
}

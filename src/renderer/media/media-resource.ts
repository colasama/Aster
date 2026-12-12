import { FramePlanError } from "../frame-plan/types";
import type { TextRasterBounds } from "../text/text-raster-bounds";
import type { PreparedMediaIdentity } from "./media-frame-identity";

export interface MediaResource {
  mediaIdentity?: PreparedMediaIdentity;
  /** Installed pixel generation, separate from a lookup key that may advance without upload. */
  bindingGeneration?: string;
  source: string;
  kind: "image" | "text";
  texture?: GPUTexture;
  textureBytes?: number;
  textureWidth?: number;
  textureHeight?: number;
  bindGroup?: GPUBindGroup;
  textBounds?: TextRasterBounds;
  textSignature?: string;
}

interface MediaResourceLifetime {
  pins: number;
  retired: boolean;
  destroyed: boolean;
}

const lifetimes = new WeakMap<MediaResource, MediaResourceLifetime>();

/** Acquires every owner atomically before encoding commands that reference its texture. */
export function retainMediaResources(resources: readonly MediaResource[]): () => void {
  const owners = [...new Set(resources)];
  const states = owners.map((resource) => {
    let state = lifetimes.get(resource);
    if (!state) {
      state = { pins: 0, retired: false, destroyed: false };
      lifetimes.set(resource, state);
    }
    if (state.retired)
      throw new FramePlanError(
        "missing_resource",
        "Media resource was retired before frame acquisition",
      );
    return state;
  });
  for (const state of states) state.pins += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    owners.forEach((resource, index) => {
      states[index].pins -= 1;
      if (states[index].retired) destroyMediaResource(resource);
    });
  };
}

export function mediaResourceRetired(resource: MediaResource): boolean {
  return lifetimes.get(resource)?.retired === true;
}

/** Pinned generations cannot be overwritten while a frame still holds their binding. */
export function mediaResourcePinned(resource: MediaResource): boolean {
  return (lifetimes.get(resource)?.pins ?? 0) > 0;
}

export function destroyMediaResource(resource?: MediaResource): void {
  if (!resource) return;
  let state = lifetimes.get(resource);
  if (!state) {
    state = { pins: 0, retired: false, destroyed: false };
    lifetimes.set(resource, state);
  }
  state.retired = true;
  if (state.pins > 0 || state.destroyed) return;
  state.destroyed = true;
  resource.texture?.destroy();
}

export function sweepMediaResources(
  resources: Map<string, MediaResource>,
  activeLayerIds: ReadonlySet<string>,
): void {
  for (const [layerId, resource] of resources) {
    if (activeLayerIds.has(layerId)) continue;
    destroyMediaResource(resource);
    resources.delete(layerId);
  }
}

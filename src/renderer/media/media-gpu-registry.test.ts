import { describe, expect, it, vi } from "vitest";
import { contentResourceHashSync } from "../frame-plan/resources";
import { mediaFrameMessages } from "./media-frame-identity";
import { MediaGpuRegistry } from "./media-gpu-registry";
import { destroyMediaResource, type MediaResource } from "./media-resource";

function owner(): MediaResource {
  return {
    source: "asset",
    kind: "image",
    texture: { destroy: vi.fn() } as unknown as GPUTexture,
    bindGroup: {} as GPUBindGroup,
    textureBytes: 16,
    textureWidth: 2,
    textureHeight: 2,
    mediaIdentity: {
      source: { source_id: "asset", content_identity: "asset-v1", media_kind: "image" },
      sample: { kind: "image" },
    },
  };
}

function admit(registry: MediaGpuRegistry, resource: MediaResource) {
  const [source, frame] = mediaFrameMessages(resource, "snapshot");
  registry.apply(source);
  registry.apply(frame, resource, resource.bindGroup);
  return { source, frame };
}

describe("persistent GPU media registrations", () => {
  it("authenticates changed descriptors despite a known hash and never skips binding checks", () => {
    const registry = new MediaGpuRegistry();
    const resource = owner();
    const { source, frame } = admit(registry, resource);
    const forged = structuredClone(source);
    if (forged.kind !== "media_source") throw Error("Expected source");
    forged.descriptor.content_identity = "different bytes";
    expect(() => registry.apply(forged)).toThrow(
      expect.objectContaining({ code: "hash_mismatch" }),
    );
    const extra = { ...source, extra: true };
    expect(() => registry.apply(extra)).toThrow();
    registry.apply(structuredClone(source));
    resource.bindGroup = {} as GPUBindGroup;
    expect(() => registry.apply(frame, resource, resource.bindGroup)).toThrow(
      expect.objectContaining({ code: "resource_generation_mismatch" }),
    );
    registry.destroy();
    expect(() => registry.apply(source)).toThrow(/destroyed/);
  });

  it("keeps replaced owners resident until their independent GPU leases complete", () => {
    const registry = new MediaGpuRegistry();
    const old = owner();
    const { frame } = admit(registry, old);
    const first = registry.pin([frame.hash]);
    destroyMediaResource(old);
    const replacement = owner();
    admit(registry, replacement);
    const second = registry.pin([frame.hash]);
    expect(first.bindingForHash(frame.hash)).toBe(old.bindGroup);
    expect(second.bindingForHash(frame.hash)).toBe(replacement.bindGroup);
    expect(registry.statistics.gpuBytes).toBe(32);
    registry.destroy();
    destroyMediaResource(replacement);
    expect(registry.statistics.gpuBytes).toBe(32);
    first.release();
    expect(old.texture?.destroy).toHaveBeenCalledOnce();
    expect(replacement.texture?.destroy).not.toHaveBeenCalled();
    expect(registry.statistics.gpuBytes).toBe(16);
    second.release();
    expect(replacement.texture?.destroy).toHaveBeenCalledOnce();
    expect(registry.statistics).toEqual({ resources: 0, descriptorBytes: 0, gpuBytes: 0 });
  });

  it("bounds registered bytes and counts aliases of a physical texture once", () => {
    const resource = owner();
    const tiny = new MediaGpuRegistry({ gpuBytes: 15 });
    const [source, frame] = mediaFrameMessages(resource, "snapshot");
    tiny.apply(source);
    const before = tiny.statistics;
    expect(() => tiny.apply(frame, resource, resource.bindGroup)).toThrow(
      expect.objectContaining({ code: "resource_budget_exceeded" }),
    );
    expect(tiny.statistics).toEqual(before);
    const metadataLimited = new MediaGpuRegistry({ descriptorBytes: 1 });
    expect(() => metadataLimited.apply(source)).toThrow(
      expect.objectContaining({ code: "resource_budget_exceeded" }),
    );
    const registry = new MediaGpuRegistry({ gpuBytes: 16 });
    admit(registry, resource);
    const alternate = mediaFrameMessages(resource, "another-scope");
    registry.apply(alternate[0]);
    registry.apply(alternate[1], resource, resource.bindGroup);
    expect(registry.statistics.gpuBytes).toBe(16);
    const wrong = structuredClone(frame);
    if (wrong.kind !== "media_frame") throw Error("Expected frame");
    wrong.descriptor.width = 3;
    wrong.hash = contentResourceHashSync(wrong);
    expect(() => registry.apply(wrong, resource, resource.bindGroup)).toThrow(
      expect.objectContaining({ code: "resource_generation_mismatch" }),
    );
  });
});

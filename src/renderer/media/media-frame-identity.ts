import { copyWireValue, sameCanonicalValue } from "../frame-plan/canonical";
import { compositionIdentityFromString } from "../frame-plan/composition-identity";
import type {
  MediaFrameDescriptor,
  MediaSample,
  MediaSourceDescriptor,
} from "../frame-plan/media-descriptors";
import { type RasterBounds, type RasterSample, rasterSample } from "../frame-plan/raster-sample";
import { contentResourceHashSync } from "../frame-plan/resources";
import { FramePlanError, type PutResource, type ResourceContent } from "../frame-plan/types";
import type { MediaResource } from "./media-resource";

export interface PreparedMediaIdentity {
  source: Omit<MediaSourceDescriptor, "authorization_scope">;
  sample: Exclude<MediaSample, { kind: "video" }>;
}

// One source/frame pair per live owner; returned messages never expose this verified snapshot.
const identities = new WeakMap<MediaResource, [PutResource, PutResource]>();

export function preparedRasterIdentity(
  sourceId: string,
  origin: RasterSample["origin"],
  generation: string,
  bounds: RasterBounds,
): PreparedMediaIdentity {
  const sample = rasterSample(origin, bounds);
  return {
    source: {
      source_id: compositionIdentityFromString(sourceId),
      content_identity: JSON.stringify([generation, sample.bounds_f64_le]),
      media_kind: "raster",
    },
    sample,
  };
}

export function mediaFrameMessages(
  resource: MediaResource,
  scope: string,
): [PutResource, PutResource] {
  const identity = resource.mediaIdentity;
  if (!identity || !resource.textureWidth || !resource.textureHeight)
    throw new FramePlanError(
      "missing_resource",
      "Bound media lacks prepared identity or texture extent",
    );
  const source: MediaSourceDescriptor = { ...identity.source, authorization_scope: scope };
  const sourceContent = { kind: "media_source" as const, descriptor: source };
  const previous = identities.get(resource);
  const sourceMessage: PutResource =
    previous?.[0].kind === "media_source" && sameCanonicalValue(source, previous[0].descriptor)
      ? previous[0]
      : ownedMediaMessage(sourceContent);
  const descriptor: MediaFrameDescriptor = {
    source: sourceMessage.hash,
    sample: identity.sample,
    width: resource.textureWidth,
    height: resource.textureHeight,
    format: "rgba8unorm-srgb",
  };
  const frameContent = { kind: "media_frame" as const, descriptor };
  const messages: [PutResource, PutResource] = [
    sourceMessage,
    previous?.[1].kind === "media_frame" && sameCanonicalValue(descriptor, previous[1].descriptor)
      ? previous[1]
      : ownedMediaMessage(frameContent),
  ];
  identities.set(resource, messages);
  return copyWireValue(messages);
}

/** Snapshot only cache misses; nested source identities and sample arrays remain privately owned. */
function ownedMediaMessage(content: ResourceContent): PutResource {
  const owned = structuredClone(content);
  return { type: "put_resource", ...owned, hash: contentResourceHashSync(owned) };
}

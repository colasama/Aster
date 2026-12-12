import { evaluateAnimatable, evaluateEffectParameter } from "../animation/timeline";
import { resolveTextStyle } from "../layers/text-style";
import type { Composition, Id, Layer, Project } from "../types";
import { getProperty, type PropertyPath } from "./operations";

const MAX_CONTEXT_LAYERS = 128;
const MAX_SELECTED_LAYERS = 16;
const MAX_EFFECTS_PER_LAYER = 32;
const MAX_PARAMETERS_PER_EFFECT = 32;
const MAX_KEYFRAME_TIMES = 64;

const propertyPaths: PropertyPath[] = [
  "position.0",
  "position.1",
  "position.2",
  "rotation.0",
  "rotation.1",
  "rotation.2",
  "scale.0",
  "scale.1",
  "scale.2",
  "opacity",
];
const cameraPropertyPaths: PropertyPath[] = [
  "camera.pointOfInterest.0",
  "camera.pointOfInterest.1",
  "camera.pointOfInterest.2",
  "camera.orientation.0",
  "camera.orientation.1",
  "camera.orientation.2",
  "camera.zoom",
  "camera.filmSize",
  "camera.orthographicSize",
  "camera.focusDistance",
  "camera.aperture",
  "camera.blurLevel",
  "camera.focusAreaWidth",
  "camera.nearBlurLevel",
  "camera.farBlurLevel",
  "camera.irisRotation",
  "camera.irisRoundness",
  "camera.irisAspectRatio",
  "camera.irisDiffractionFringe",
  "camera.highlightGain",
  "camera.highlightThreshold",
  "camera.highlightSaturation",
];

export function queryProperties(composition: Composition, selectedLayerIds: Id[], time: number) {
  const selected = new Set(selectedLayerIds.slice(0, MAX_SELECTED_LAYERS));
  return composition.layers
    .filter((layer) => selected.has(layer.id))
    .map((layer) => ({
      id: layer.id,
      name: boundedText(layer.name),
      kind: layer.kind,
      ...(layer.kind === "text" ? { textStyle: structuredClone(resolveTextStyle(layer)) } : {}),
      properties: Object.fromEntries(
        [
          ...propertyPaths,
          ...(layer.camera ? cameraPropertyPaths : []),
          ...(layer.shape?.morph ? ["shape.morphProgress" as const] : []),
        ].map((path) => {
          const property = getProperty(layer, path);
          return [
            path,
            {
              value: finite(evaluateAnimatable(property, time)),
              animated: property.mode === "animated",
              keyframeTimes:
                property.mode === "animated"
                  ? property.keyframes.slice(0, MAX_KEYFRAME_TIMES).map((keyframe) => keyframe.time)
                  : [],
            },
          ];
        }),
      ),
      effects: queryLayerEffects(layer, time),
    }));
}

function queryLayerEffects(layer: Layer, time: number) {
  return layer.effects.slice(0, MAX_EFFECTS_PER_LAYER).map((effect) => ({
    id: effect.id,
    type: effect.type,
    enabled: effect.enabled,
    parameters: Object.fromEntries(
      Object.keys(effect.parameters)
        .slice(0, MAX_PARAMETERS_PER_EFFECT)
        .map((parameter) => [
          parameter,
          finite(evaluateEffectParameter(effect, parameter, time, effect.parameters[parameter])),
        ]),
    ),
    ...(effect.parameterExpressions ? { expressions: { ...effect.parameterExpressions } } : {}),
  }));
}

export function queryEffects(composition: Composition, time: number) {
  return composition.layers.flatMap((layer) =>
    queryLayerEffects(layer, time).map((effect) => ({ layerId: layer.id, ...effect })),
  );
}

export function queryTimeline(composition: Composition) {
  return composition.layers.slice(0, MAX_CONTEXT_LAYERS).map((layer) => ({
    id: layer.id,
    name: boundedText(layer.name),
    kind: layer.kind,
    ...(layer.kind === "text" ? { textStyle: structuredClone(resolveTextStyle(layer)) } : {}),
    inPoint: finite(layer.inPoint),
    outPoint: finite(layer.outPoint),
    sourceOffset: finite(layer.timeOffset ?? 0),
    sourceStretch: finite(layer.timeStretch ?? 1),
    audio:
      layer.audio && (layer.kind === "audio" || layer.kind === "video")
        ? {
            enabled: layer.audioEnabled !== false,
            solo: layer.solo,
            levelsDb: layer.audio.levelsDb.map(finite),
            pan: finite(layer.audio.pan),
            muted: layer.audio.muted,
            reversed: layer.audio.reversed,
          }
        : undefined,
    keyframeCount: countLayerKeyframes(layer),
    effectTypes: layer.effects.slice(0, MAX_EFFECTS_PER_LAYER).map((effect) => effect.type),
  }));
}

export function queryAssets(project: Project) {
  return project.sources.slice(0, MAX_CONTEXT_LAYERS).map((source) => ({
    id: source.id,
    kind: source.kind,
    name: boundedText(source.name),
    mimeType: boundedText(source.mimeType),
    width: "width" in source ? source.width : undefined,
    height: "height" in source ? source.height : undefined,
    duration: "duration" in source ? source.duration : undefined,
    audio:
      source.kind === "audio"
        ? {
            streamIndex: source.streamIndex,
            channels: source.channels,
            sampleRate: source.sampleRate,
          }
        : source.kind === "video"
          ? source.audio
          : undefined,
  }));
}

function countLayerKeyframes(layer: Layer): number {
  const transform = [
    ...layer.transform.position,
    ...layer.transform.rotation,
    ...layer.transform.scale,
    ...layer.transform.anchor,
    layer.transform.opacity,
  ];
  const transformCount = transform.reduce(
    (total, property) => total + (property.mode === "animated" ? property.keyframes.length : 0),
    0,
  );
  const effectCount = layer.effects.reduce(
    (total, effect) =>
      total +
      Object.values(effect.parameterKeyframes ?? {}).reduce(
        (subtotal, keyframes) => subtotal + keyframes.length,
        0,
      ),
    0,
  );
  return transformCount + effectCount;
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function boundedText(value: string): string {
  return value.slice(0, 256);
}

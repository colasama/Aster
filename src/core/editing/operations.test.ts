import { describe, expect, it } from "vitest";
import { createLayerForComposition } from "../layers/layer-factory";
import { createDemoProject } from "../project/demo-project";
import { activeComposition } from "../project/project";
import { applyOperations, type Operation } from "./operations";

describe("operations", () => {
  it("keeps complete supplementary characters at the native text limit", () => {
    const source = createDemoProject();
    const composition = activeComposition(source);
    const layer = createLayerForComposition("text", composition);
    composition.layers = [layer];
    const edit = (text: string) =>
      activeComposition(
        applyOperations(source, [{ type: "setTextContent", layerId: layer.id, text }]),
      ).layers[0].text;
    const prefix = "漢".repeat(19_998);
    expect(edit(`${prefix}🌏終`)).toBe(`${prefix}🌏`);
    expect(edit(`${prefix}字🌏`)).toBe(`${prefix}字`);
  });

  it("rejects locked-layer writes while preserving monitor switches and unlock", () => {
    const project = createDemoProject();
    const composition = activeComposition(project);
    const audio = createLayerForComposition("audio", composition);
    const camera = createLayerForComposition("camera", composition);
    const solid = createLayerForComposition("solid", composition);
    const text = createLayerForComposition("text", composition);
    for (const layer of [audio, camera, solid, text]) layer.locked = true;
    composition.layers = [audio, camera, solid, text];
    if (!audio.audio || !camera.camera || !solid.solid || !text.textStyle)
      throw new Error("Expected specialized layer settings");

    const writes: Operation[] = [
      {
        type: "setLayerAudioSettings",
        layerId: audio.id,
        audio: { ...audio.audio, muted: true },
      },
      {
        type: "setCameraSettings",
        layerId: camera.id,
        camera: { ...camera.camera, zoom: { mode: "static", value: 4200 } },
      },
      {
        type: "setSolidSettings",
        layerId: solid.id,
        solid: { ...solid.solid, width: 640 },
      },
      { type: "setTextContent", layerId: text.id, text: "LOCK BYPASS" },
      { type: "toggleLayer", layerId: text.id, field: "motionBlur" },
    ];
    for (const operation of writes)
      expect(() => applyOperations(project, [operation])).toThrow("Layer is locked");

    const monitored = applyOperations(project, [
      { type: "toggleLayer", layerId: text.id, field: "visible" },
      { type: "toggleLayer", layerId: text.id, field: "solo" },
    ]);
    const monitoredText = activeComposition(monitored).layers.find((layer) => layer.id === text.id);
    expect(monitoredText).toMatchObject({ locked: true, visible: false, solo: true });

    const unlocked = applyOperations(project, [
      { type: "toggleLayer", layerId: text.id, field: "locked" },
      { type: "setTextContent", layerId: text.id, text: "EDITABLE" },
    ]);
    expect(activeComposition(unlocked).layers.find((layer) => layer.id === text.id)).toMatchObject({
      locked: false,
      text: "EDITABLE",
    });
    expect(text).toMatchObject({ locked: true, text: "NEW TEXT" });
  });

  it("sets and removes an effect-local mask without mutating the source", () => {
    const source = createDemoProject();
    const layer = activeComposition(source).layers[0];
    const effect = layer.effects[0];
    const masked = applyOperations(source, [
      {
        type: "setEffectMask",
        layerId: layer.id,
        effectId: effect.id,
        mask: {
          shape: "ellipse",
          center: [50, 50],
          size: [60, 40],
          feather: 24,
          opacity: 85,
          invert: false,
        },
      },
    ]);

    expect(activeComposition(masked).layers[0].effects[0].mask?.size).toEqual([60, 40]);
    expect(effect.mask).toBeUndefined();
    const unmasked = applyOperations(masked, [
      { type: "setEffectMask", layerId: layer.id, effectId: effect.id, mask: undefined },
    ]);
    expect(activeComposition(unmasked).layers[0].effects[0].mask).toBeUndefined();
  });

  it("updates keyframe value, temporal easing, and spatial handles atomically", () => {
    const source = createDemoProject();
    const layer = activeComposition(source).layers.find((entry) => entry.name === "ASTER");
    if (!layer) throw new Error("Expected ASTER layer");
    const position = layer.transform.position[1];
    if (position.mode !== "animated") throw new Error("Expected animated Y position");
    const keyframe = position.keyframes[1];
    const next = applyOperations(source, [
      {
        type: "updateKeyframe",
        layerId: layer.id,
        path: "position.1",
        keyframeId: keyframe.id,
        time: 1.5,
        value: 840,
        interpolation: "bezier",
        easing: [0.2, 0.1, 0.8, 0.9],
        spatialIn: -120,
        spatialOut: 80,
      },
    ]);
    const updated = activeComposition(next).layers.find((entry) => entry.id === layer.id);
    const updatedPosition = updated?.transform.position[1];
    expect(updatedPosition?.mode).toBe("animated");
    if (updatedPosition?.mode !== "animated") throw new Error("Expected animated Y position");
    expect(updatedPosition.keyframes.find((entry) => entry.id === keyframe.id)).toMatchObject({
      time: 1.5,
      value: 840,
      easing: [0.2, 0.1, 0.8, 0.9],
      spatialIn: -120,
      spatialOut: 80,
    });
  });

  it("validates parenting cycles", () => {
    const source = createDemoProject();
    const [first, second] = activeComposition(source).layers;
    const parented = applyOperations(source, [
      { type: "setParent", layerId: second.id, parentId: first.id },
    ]);
    expect(activeComposition(parented).layers[1].parentId).toBe(first.id);
    expect(() =>
      applyOperations(parented, [{ type: "setParent", layerId: first.id, parentId: second.id }]),
    ).toThrow("cycle");
  });

  it("upserts and removes effect parameter keyframes without mutating the source", () => {
    const source = createDemoProject();
    const layer = activeComposition(source).layers[0];
    const effect = layer.effects[0];
    const keyed = applyOperations(source, [
      {
        type: "addEffectParameterKeyframe",
        layerId: layer.id,
        effectId: effect.id,
        parameter: "exposure",
        keyframe: { id: "first", time: 1, value: 2, interpolation: "linear" },
      },
      {
        type: "setEffectParameterAtTime",
        layerId: layer.id,
        effectId: effect.id,
        parameter: "exposure",
        time: 1,
        value: 3,
        keyframeId: "updated",
      },
    ]);
    const keyedEffect = activeComposition(keyed).layers[0].effects[0];
    expect(keyedEffect.parameterKeyframes?.exposure).toEqual([
      expect.objectContaining({ id: "updated", time: 1, value: 3 }),
    ]);
    expect(effect.parameterKeyframes).toBeUndefined();

    const moved = applyOperations(keyed, [
      {
        type: "moveEffectParameterKeyframe",
        layerId: layer.id,
        effectId: effect.id,
        parameter: "exposure",
        keyframeId: "updated",
        time: 2,
      },
    ]);
    expect(activeComposition(moved).layers[0].effects[0].parameterKeyframes?.exposure[0].time).toBe(
      2,
    );

    const removed = applyOperations(moved, [
      {
        type: "removeEffectParameterKeyframe",
        layerId: layer.id,
        effectId: effect.id,
        parameter: "exposure",
        keyframeId: "updated",
      },
    ]);
    const removedEffect = activeComposition(removed).layers[0].effects[0];
    expect(removedEffect.parameterKeyframes?.exposure).toBeUndefined();
    expect(removedEffect.parameters.exposure).toBe(3);
  });
});

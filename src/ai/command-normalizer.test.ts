import { describe, expect, it } from "vitest";
import { createLayerForComposition } from "../core/layers/layer-factory";
import { createBlankProject } from "../core/project/project";
import { normalizeAiCommands } from "./command-normalizer";

describe("AI command normalization", () => {
  it("rejects unknown, non-finite, and semantically invalid commands", () => {
    const project = createBlankProject();
    const layer = project.compositions[0].layers[0];
    expect(() => normalizeAiCommands([{ type: "runShell" }], project, 0)).toThrow(
      "Unknown Aster command",
    );
    expect(() =>
      normalizeAiCommands(
        [{ type: "setProperty", layerId: layer.id, path: "opacity", value: Number.NaN }],
        project,
        0,
      ),
    ).toThrow("must be finite");
    expect(() =>
      normalizeAiCommands([{ type: "renameLayer", layerId: "missing", name: "Nope" }], project, 0),
    ).toThrow("Layer does not exist");
  });

  it("rejects an entire batch before returning a partially changed project", () => {
    const project = createBlankProject();
    const originalName = project.compositions[0].layers[0].name;
    expect(() =>
      normalizeAiCommands(
        [
          {
            type: "renameLayer",
            layerId: project.compositions[0].layers[0].id,
            name: "Would change",
          },
          { type: "removeEffect", layerId: project.compositions[0].layers[0].id, effectId: "none" },
        ],
        project,
        0,
      ),
    ).toThrow("Effect does not exist");
    expect(project.compositions[0].layers[0].name).toBe(originalName);
  });

  it.each([65, 107, 2048])(
    "precomposes %i layers while preserving their parent hierarchy",
    (count) => {
      const project = createBlankProject();
      const composition = project.compositions[0];
      const parent = createLayerForComposition("null", composition, 3);
      const children = Array.from({ length: count - 1 }, () => ({
        ...createLayerForComposition("shape", composition, 3),
        parentId: parent.id,
      }));
      const untouched = createLayerForComposition("solid", composition);
      const selected = [parent, ...children];
      composition.layers = [...selected, untouched];
      const result = normalizeAiCommands(
        [
          {
            type: "precomposeLayers",
            layerIds: selected.map((layer) => layer.id),
            name: "Whole shot",
          },
        ],
        project,
        3,
      );
      const root = result.project.compositions[0];
      const wrapper = root.layers[0];
      const nested = result.project.compositions.find((c) => c.id === wrapper.sourceCompositionId);
      expect(root.layers).toHaveLength(2);
      expect(root.layers[1]).toEqual(untouched);
      expect(wrapper).toMatchObject({
        kind: "precomposition",
        name: "Whole shot",
        inPoint: 3,
        timeOffset: 3,
      });
      expect(nested?.layers).toEqual(selected);
      expect(composition.layers).toEqual([...selected, untouched]);
    },
  );

  it("rejects precomposition selections above 2048 IDs before mutation", () => {
    const project = createBlankProject();
    const before = structuredClone(project);
    expect(() =>
      normalizeAiCommands(
        [
          {
            type: "precomposeLayers",
            layerIds: Array.from({ length: 2049 }, (_, i) => `layer-${i}`),
          },
        ],
        project,
        0,
      ),
    ).toThrow("$command.layerIds has too many items");
    expect(project).toEqual(before);
  });

  it("validates ownership for transform and effect keyframe commands", () => {
    const project = createBlankProject();
    const layerId = project.compositions[0].layers[0].id;
    const withTracks = normalizeAiCommands(
      [
        { type: "addKeyframe", layerId, path: "opacity", time: 1, value: 0.5 },
        {
          type: "addEffect",
          layerId,
          effectType: "glow",
          parameters: { radius: 24, intensity: 1.5 },
        },
      ],
      project,
      0,
    );
    const keyframeOperation = withTracks.operations[0];
    const effectOperation = withTracks.operations[1];
    if (keyframeOperation.type !== "addKeyframe" || effectOperation.type !== "addEffect")
      throw new Error("Unexpected normalized operations");
    const edited = normalizeAiCommands(
      [
        {
          type: "updateKeyframe",
          layerId,
          path: "opacity",
          keyframeId: keyframeOperation.keyframe.id,
          time: 1.25,
          value: 0.75,
          interpolation: "linear",
        },
        {
          type: "setEffectMask",
          layerId,
          effectId: effectOperation.effect.id,
          mask: {
            shape: "ellipse",
            center: [0.5, 0.5],
            size: [0.4, 0.4],
            feather: 12,
            opacity: 1,
            invert: false,
          },
        },
        {
          type: "addEffectParameterKeyframe",
          layerId,
          effectId: effectOperation.effect.id,
          parameter: "radius",
          time: 1,
          value: 48,
        },
      ],
      withTracks.project,
      0,
    );
    expect(edited.project.compositions[0].layers[0].effects[0].mask?.shape).toBe("ellipse");
    expect(
      edited.project.compositions[0].layers[0].effects[0].parameterKeyframes?.radius,
    ).toHaveLength(1);
    expect(() =>
      normalizeAiCommands(
        [
          {
            type: "moveEffectParameterKeyframe",
            layerId,
            effectId: effectOperation.effect.id,
            parameter: "radius",
            keyframeId: "missing",
            time: 2,
          },
        ],
        edited.project,
        0,
      ),
    ).toThrow("Effect keyframe does not exist");
  });
});

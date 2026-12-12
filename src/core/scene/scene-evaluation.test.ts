import { describe, expect, it } from "vitest";
import { createLayerForComposition } from "../layers/layer-factory";
import { createBlankProject } from "../project/project";
import { flattenSceneLayers } from "./scene-evaluation";

describe("editor scene evaluation", () => {
  it("selects exactly one side of a fractional-frame cut inside an offset shot", () => {
    const project = createBlankProject();
    const root = project.compositions[0];
    const shot = { ...structuredClone(root), id: "offset-shot" };
    const before = createLayerForComposition("shape", shot);
    const after = createLayerForComposition("shape", shot);
    before.outPoint = after.inPoint = 1 / 30;
    shot.layers = [before, after];
    const wrapper = createLayerForComposition("precomposition", root);
    wrapper.sourceCompositionId = shot.id;
    wrapper.inPoint = 53;
    wrapper.outPoint = 55;
    root.layers = [wrapper];
    project.compositions.push(shot);
    const ids = (time: number) =>
      flattenSceneLayers(root, project, time).map((entry) => entry.layer.id);
    expect(ids(1591 / 30)).toEqual([after.id]);
    expect(ids(1591 / 30 - 1e-7)).toEqual([before.id]);
    expect(ids(1591 / 30 + 1e-7)).toEqual([after.id]);
  });

  it("rejects recursive precomposition cycles", () => {
    const project = createBlankProject();
    const root = project.compositions[0];
    const nested = structuredClone(root);
    nested.id = crypto.randomUUID();
    const rootWrapper = createLayerForComposition("precomposition", root);
    rootWrapper.sourceCompositionId = nested.id;
    const nestedWrapper = createLayerForComposition("precomposition", nested);
    nestedWrapper.sourceCompositionId = root.id;
    root.layers = [rootWrapper];
    nested.layers = [nestedWrapper];
    project.compositions.push(nested);
    expect(flattenSceneLayers(root, project, 0)).toEqual([]);
  });

  it("bounds recursively multiplied precomposition clones", () => {
    const project = createBlankProject();
    const root = project.compositions[0];
    const nested = createBlankProject().compositions[0];
    nested.id = crypto.randomUUID();
    nested.layers[0].cloner = {
      distribution: { kind: "grid", count: [512, 128, 1], spacing: [1, 1, 0] },
      effectors: [],
    };
    const wrapper = createLayerForComposition("precomposition", root);
    wrapper.sourceCompositionId = nested.id;
    wrapper.cloner = {
      distribution: { kind: "grid", count: [2, 1, 1], spacing: [1, 0, 0] },
      effectors: [],
    };
    root.layers = [wrapper];
    project.compositions.push(nested);

    expect(flattenSceneLayers(root, project, 0)).toHaveLength(65_536);
  });
});

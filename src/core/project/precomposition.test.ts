import { describe, expect, it } from "vitest";
import { createLayerForComposition } from "../layers/layer-factory";
import { flattenSceneLayers } from "../scene/scene-evaluation";
import { createDemoProject } from "./demo-project";
import { precomposeLayers } from "./precomposition";
import { createBlankProject } from "./project";
import { validateProjectDocument } from "./project-file";

describe("precomposition creation", () => {
  it("keeps the nested work area frame-aligned when layer times fall between frames", () => {
    const project = createBlankProject();
    const composition = project.compositions[0];
    const layer = createLayerForComposition("text", composition);
    layer.inPoint = 1.01;
    layer.outPoint = 3.3337;
    composition.layers.push(layer);
    const result = precomposeLayers(project, [layer.id]);
    const nested = result?.project.compositions.find((c) => c.id === result.nestedCompositionId);
    expect(nested?.duration).toBeCloseTo(101 / 30, 9);
    expect(nested?.workArea.start).toBeCloseTo(1, 9);
    expect(() => validateProjectDocument(result?.project)).not.toThrow();
  });

  it("preserves evaluated appearance and stacking at the same project time", () => {
    const project = createDemoProject();
    const source = project.compositions[0];
    const layer = source.layers[0];
    const time = 0.72;
    const before = flattenSceneLayers(source, project, time).find(
      (scene) => scene.layer.id === layer.id,
    );
    const originalIndex = source.layers.findIndex((candidate) => candidate.id === layer.id);

    const result = precomposeLayers(project, [layer.id]);
    expect(result).toBeDefined();
    if (!result) return;
    const root = result.project.compositions[0];
    const after = flattenSceneLayers(root, result.project, time).find(
      (scene) => scene.layer.id === layer.id,
    );
    expect(root.layers.findIndex((candidate) => candidate.id === result.wrapperId)).toBe(
      originalIndex,
    );
    expect(after?.transform.position).toEqual(before?.transform.position);
    expect(after?.transform.opacity).toBeCloseTo(before?.transform.opacity ?? 0);
  });

  it("removes parent references that would cross the composition boundary", () => {
    const project = createDemoProject();
    const source = project.compositions[0];
    const parent = source.layers[0];
    const child = source.layers[1];
    child.parentId = parent.id;
    const result = precomposeLayers(project, [child.id]);
    expect(result).toBeDefined();
    const nested = result?.project.compositions.find(
      (composition) => composition.id === result.nestedCompositionId,
    );
    expect(nested?.layers[0].parentId).toBeUndefined();
  });
});

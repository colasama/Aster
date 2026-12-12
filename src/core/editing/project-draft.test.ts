import { expect, it } from "vitest";
import { createLayerForComposition } from "../layers/layer-factory";
import { createDemoProject } from "../project/demo-project";
import { createBlankComposition } from "../project/project";
import { applyOperations, type Operation } from "./operations";

it("shares only untouched layers across previews and isolates keyframes reused as inputs", () => {
  const project = createDemoProject();
  project.compositions.push(createBlankComposition());
  const [main, other] = project.compositions;
  const [title, subtitle] = main.layers;
  const opacity = title.transform.opacity;
  if (opacity.mode !== "animated") throw new Error("Expected animated title");
  const keyframe = opacity.keyframes[0];
  const original = structuredClone(project);
  const preview = applyOperations(project, [
    { type: "setProperty", layerId: title.id, path: "position.0", value: 123 },
  ]);
  expect(preview.compositions[1]).toBe(other);
  expect(preview.compositions[0].layers[1]).toBe(subtitle);
  const commit = applyOperations(preview, [
    { type: "addKeyframe", layerId: title.id, path: "position.0", keyframe },
    {
      type: "moveKeyframe",
      layerId: title.id,
      path: "position.0",
      keyframeId: keyframe.id,
      time: 2,
    },
  ]);
  expect(commit.compositions[0].layers[0].transform.position[0]).toMatchObject({
    keyframes: [{ time: 2 }],
  });
  expect(preview.compositions[0].layers[0].transform.position[0]).toEqual({
    mode: "static",
    value: 123,
  });
  expect(project).toEqual(original);
});

it("isolates implicit child and adjustment edits when switching compositions mid-transaction", () => {
  const project = createDemoProject();
  const main = project.compositions[0];
  const next = createBlankComposition();
  const parent = createLayerForComposition("null", next);
  const child = createLayerForComposition("text", next);
  child.parentId = parent.id;
  next.layers = [parent, child, createLayerForComposition("adjustment", next)];
  project.compositions.push(next);
  const original = structuredClone(project);
  const edits: Operation[] = [
    { type: "setActiveComposition", compositionId: next.id },
    { type: "removeLayer", layerId: parent.id },
    {
      type: "setCompositionSettings",
      compositionId: next.id,
      name: next.name,
      width: 400,
      height: 320,
      frameRate: next.frameRate,
      duration: next.duration,
    },
  ];
  expect(() =>
    applyOperations(project, [...edits, { type: "removeLayer", layerId: parent.id }]),
  ).toThrow(/does not exist/);
  const result = applyOperations(project, edits);
  expect(result.compositions[0]).toBe(main);
  expect(result.compositions[1].layers[0].parentId).toBeUndefined();
  expect(result.compositions[1].layers[1].size).toEqual([400, 320]);
  expect(project).toEqual(original);
});

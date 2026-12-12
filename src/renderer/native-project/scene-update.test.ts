import { expect, it } from "vitest";
import { applyOperations } from "../../core/editing/operations";
import { createLayerForComposition } from "../../core/layers/layer-factory";
import { createBlankProject } from "../../core/project/project";
import type { NativePreviewDescriptor } from "../../core/rendering/native-preview-protocol";
import { ProjectSession } from "../../core/session/project-session";
import type { Project } from "../../core/types";
import { sceneUpdate } from "./scene-update";

function payload(base: Project, next: Project, fontGeneration = 1) {
  const composition = base.compositions[0];
  const ready: NativePreviewDescriptor = {
    generation: 1,
    fontGeneration,
    width: composition.width,
    height: composition.height,
    adapter: {},
    source: {
      kind: "project",
      authored_sha256: "",
      runtime_sha256: "",
      scope: "test",
      revision: 1,
      composition_id: composition.id,
    },
  };
  const update = sceneUpdate(base, next, ready, 2);
  return update && JSON.parse(update.payload);
}

it("orders by ID and sends detached children along with additions in both directions", () => {
  const base = createBlankProject();
  const composition = base.compositions[0];
  const parent = createLayerForComposition("null", composition);
  const child = composition.layers[0];
  child.parentId = parent.id;
  composition.layers.push(parent);
  const session = new ProjectSession(base);
  session.dispatch({
    type: "operation",
    operations: [{ type: "removeLayer", layerId: parent.id }],
  });
  const removed = session.state.project;
  const delta = payload(base, removed);
  expect(delta.orders).toEqual([{ compositionId: composition.id, ids: [child.id] }]);
  expect(delta.layers).toHaveLength(1);
  expect(delta.layers[0].layer.parentId).toBeUndefined();
  session.dispatch({ type: "undo" });
  const restored = session.state.project;
  const undo = payload(removed, restored);
  expect(undo.orders[0].ids).toEqual([child.id, parent.id]);
  expect(undo.layers.map(({ id }: { id: string }) => id)).toEqual([child.id, parent.id]);
  expect(undo.layers[0].layer.parentId).toBe(parent.id);
  session.dispatch({ type: "redo" });
  expect(payload(restored, session.state.project)).toEqual(delta);
});

it("tracks same-ID replacements and resolves sibling branches after a reorder", () => {
  const base = createBlankProject();
  const c = base.compositions[0];
  const layer = c.layers[0];
  const other = createLayerForComposition("text", c);
  c.layers.push(other);
  const edited = applyOperations(base, [{ type: "renameLayer", layerId: other.id, name: "Draft" }]);
  const replacement = applyOperations(base, [
    { type: "removeLayer", layerId: layer.id },
    { type: "addLayer", layer: { ...layer, name: "New" } },
  ]);
  const changed = payload(base, replacement);
  expect(changed.orders).toBeUndefined();
  expect(changed.layers[0].layer.name).toBe("New");
  const reordered = applyOperations(replacement, [
    { type: "reorderLayer", layerId: other.id, index: 0 },
  ]);
  expect(payload(replacement, reordered).layers).toEqual([]);
  const delta = payload(edited, reordered);
  expect(delta.orders[0].ids).toEqual([other.id, layer.id]);
  expect(delta.layers.map(({ layer }: { layer: { name: string } }) => layer.name)).toEqual([
    other.name,
    "New",
  ]);
});

it("requests admission for new resources and changes to timed media order", () => {
  const base = createBlankProject();
  const c = base.compositions[0];
  const text = createLayerForComposition("text", c);
  const video = createLayerForComposition("video", c);
  const audio = createLayerForComposition("audio", c);
  c.layers.push(audio, video);
  const add = applyOperations(base, [{ type: "addLayer", layer: text }]);
  expect(payload(base, add, 0)).toBeUndefined();
  expect(payload(base, add).layers[0].id).toBe(text.id);
  const moved = applyOperations(base, [{ type: "reorderLayer", layerId: video.id, index: 0 }]);
  expect(payload(base, moved)).toBeUndefined();
  const removed = applyOperations(base, [{ type: "removeLayer", layerId: audio.id }]);
  expect(payload(base, removed)).toBeUndefined();
  expect(payload(removed, base)).toBeUndefined();
});

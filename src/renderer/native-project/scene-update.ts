import { changesBetween } from "../../core/editing/project-changes";
import type { NativePreviewDescriptor } from "../../core/rendering/native-preview-protocol";
import { MAX_CHANGE_BYTES, type SceneUpdate } from "../../core/rendering/scene-protocol";
import type { Layer, Project } from "../../core/types";
import { EFFECT_REGISTRY } from "../../effects/registry";

const localKinds = new Set(["shape", "solid", "text", "null", "adjustment", "camera", "light"]);
const builtins = new Set(EFFECT_REGISTRY.map((effect) => effect.type));

function canReplace(before: Layer | undefined, layer: Layer, ready: NativePreviewDescriptor) {
  if (!before) {
    if (
      !localKinds.has(layer.kind) ||
      layer.sourceId ||
      layer.sourceCompositionId ||
      layer.generator ||
      layer.mesh
    )
      return false;
    if (layer.kind === "text" && !ready.fontGeneration) return false;
  } else if (
    before.kind !== layer.kind ||
    before.sourceId !== layer.sourceId ||
    before.sourceCompositionId !== layer.sourceCompositionId ||
    before.generator?.pluginId !== layer.generator?.pluginId ||
    before.generator?.nodeType !== layer.generator?.nodeType
  )
    return false;
  return layer.effects.every(
    (effect) =>
      builtins.has(effect.type) || before?.effects.some((old) => old.type === effect.type),
  );
}

function timedMedia(layer: Layer) {
  return layer.kind === "audio" || layer.kind === "video";
}

/** Always diff from the last acknowledged project, never from the last queued gesture. */
export function sceneUpdate(
  base: Project,
  project: Project,
  ready: NativePreviewDescriptor,
  revision: number,
  editingLayerId?: string,
  selectedLayerId?: string,
): SceneUpdate | undefined {
  const writes = changesBetween(base, project);
  if (!writes) return;
  const layers: Array<{ compositionId: string; id: string; layer: Layer }> = [];
  const orders: Array<{ compositionId: string; ids: string[] }> = [];
  for (const [compositionId, indices] of writes) {
    const before = base.compositions.find((c) => c.id === compositionId)?.layers;
    const after = project.compositions.find((c) => c.id === compositionId)?.layers;
    if (!before || !after) return;
    if (indices !== "order") {
      for (const [id, index] of indices) {
        const layer = after[index];
        if (
          layer?.id !== id ||
          before[index]?.id !== id ||
          !canReplace(before[index], layer, ready)
        )
          return;
        layers.push({ compositionId, id, layer });
      }
      continue;
    }
    // A structural edit invalidates indexes and can also detach children.
    // Compare identity by ID only in this composition, including reverse edits.
    const previous = new Map(before.map((layer) => [layer.id, layer]));
    const timed = before.filter(timedMedia);
    let mediaIndex = 0;
    const ids: string[] = [];
    for (const layer of after) {
      const { id } = layer;
      if (timedMedia(layer) && timed[mediaIndex++]?.id !== id) return;
      const original = previous.get(id);
      previous.delete(id);
      ids.push(id);
      if (layer === original) continue;
      if (!canReplace(original, layer, ready)) return;
      layers.push({ compositionId, id, layer });
    }
    for (const removed of previous.values()) if (!localKinds.has(removed.kind)) return;
    if (ids.length !== before.length || ids.some((id, i) => id !== before[i].id))
      orders.push({ compositionId, ids });
  }
  const payload = JSON.stringify({
    layers,
    orders: orders.length ? orders : undefined,
    editingLayerId,
    selectedLayerId,
  });
  if (payload.length > MAX_CHANGE_BYTES) return;
  return { generation: ready.generation, baseRevision: ready.source.revision, revision, payload };
}

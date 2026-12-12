import { changesBetween } from "../../core/editing/project-changes";
import type { NativePreviewDescriptor } from "../../core/rendering/native-preview-protocol";
import { MAX_CHANGE_BYTES, type SceneUpdate } from "../../core/rendering/scene-protocol";
import type { Layer, Project } from "../../core/types";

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
  for (const [compositionId, indices] of writes.indexes) {
    const composition = project.compositions.find((candidate) => candidate.id === compositionId);
    for (const [id, index] of indices) {
      const layer = composition?.layers[index];
      if (!layer || layer.id !== id) return;
      layers.push({ compositionId, id, layer });
    }
  }
  const payload = JSON.stringify({ layers, editingLayerId, selectedLayerId });
  if (payload.length > MAX_CHANGE_BYTES) return;
  return { generation: ready.generation, baseRevision: ready.source.revision, revision, payload };
}

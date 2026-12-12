import type { Id, Project } from "../types";

export class LayerWrites {
  readonly indexes = new Map<Id, Map<Id, number>>();

  add(composition: Id, layer: Id, index: number) {
    let layers = this.indexes.get(composition);
    if (!layers) {
      layers = new Map();
      this.indexes.set(composition, layers);
    }
    layers.set(layer, index);
  }
}

interface Revision {
  depth: number;
  parent?: WeakRef<Revision>;
  writes?: LayerWrites;
}

// History owns document lifetimes. If an ancestor was collected or a transaction
// changed topology, the two paths will not meet and the renderer must resync.
const revisions = new WeakMap<Project, Revision>();

function revision(project: Project): Revision {
  let value = revisions.get(project);
  if (!value) {
    value = { depth: 0 };
    revisions.set(project, value);
  }
  return value;
}

export function recordLayerChanges(base: Project, project: Project, writes: LayerWrites) {
  const parent = revision(base);
  revisions.set(project, { depth: parent.depth + 1, parent: new WeakRef(parent), writes });
}

export function recordRestoration(project: Project, restored: Project) {
  // Undo/redo appends a command marker without changing the restored scene.
  revisions.set(restored, revision(project));
}

/** Union writes up to the shared ancestor, including sibling gesture samples.
 * Layer indexes are stable along both paths. */
export function changesBetween(base: Project, project: Project): LayerWrites | undefined {
  let left: Revision | undefined = revision(base);
  let right: Revision | undefined = revision(project);
  const result = new LayerWrites();
  while (left && right) {
    if (left === right) return result;
    const step: Revision = left.depth > right.depth ? left : right;
    if (!step.writes) return;
    for (const [composition, layers] of step.writes.indexes)
      for (const [id, index] of layers) result.add(composition, id, index);
    if (step === left) left = step.parent?.deref();
    else right = step.parent?.deref();
  }
}

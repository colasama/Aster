import type { Id, Project } from "../types";

export interface ProjectChanges {
  readonly base: Project;
  readonly layers: ReadonlyMap<Id, ReadonlySet<Id>>;
  readonly indexes: ReadonlyMap<Id, ReadonlyMap<Id, number>>;
}

type Writes = Omit<ProjectChanges, "base">;

interface Revision {
  parent?: WeakRef<Revision>;
  writes?: Writes;
}

// Weak links let a long playback session release snapshots beyond undo history.
// A missing ancestor requires a full resync, as does any structural transaction.
const revisions = new WeakMap<Project, Revision>();
const previous = new WeakMap<Project, { base: WeakRef<Project>; writes: Writes }>();

function revision(project: Project): Revision {
  let value = revisions.get(project);
  if (!value) {
    value = {};
    revisions.set(project, value);
  }
  return value;
}

export function recordLayerChanges(base: Project, project: Project, writes: Writes) {
  revisions.set(project, { parent: new WeakRef(revision(base)), writes });
  previous.set(project, { base: new WeakRef(base), writes });
}

export function recordRestoration(base: Project, project: Project, restored: Project) {
  // Undo/redo appends a command marker without changing the restored scene.
  revisions.set(restored, revision(project));
  const changes = changesBetween(base, project);
  if (changes) {
    const { layers, indexes } = changes;
    previous.set(restored, { base: new WeakRef(base), writes: { layers, indexes } });
  }
}

export function projectChanges(project: Project): ProjectChanges | undefined {
  const link = previous.get(project);
  const base = link?.base.deref();
  return link && base ? { base, ...link.writes } : undefined;
}

export class LayerWrites implements Writes {
  readonly layers = new Map<Id, Set<Id>>();
  readonly indexes = new Map<Id, Map<Id, number>>();

  add(composition: Id, layer: Id, index: number) {
    let ids = this.layers.get(composition);
    if (!ids) {
      ids = new Set();
      this.layers.set(composition, ids);
      this.indexes.set(composition, new Map());
    }
    ids.add(layer);
    this.indexes.get(composition)?.set(layer, index);
  }

  merge(writes: Writes) {
    for (const [composition, layers] of writes.indexes)
      for (const [layer, index] of layers) this.add(composition, layer, index);
  }
}

/** Union the two paths to the nearest shared revision. Consecutive gestures
 * normally meet in one hop. Indexes are stable across layer-only writes. */
export function changesBetween(base: Project, project: Project): ProjectChanges | undefined {
  const direct = projectChanges(project);
  if (direct?.base === base) return direct;
  let left: Revision | undefined = revision(base);
  let right: Revision | undefined = revision(project);
  const a = new Map<Revision, number>();
  const b = new Map<Revision, number>();
  const paths: Writes[][] = [[], []];
  for (let depth = 0; depth <= 100 && (left || right); depth++) {
    if (left) a.set(left, depth);
    if (right) b.set(right, depth);
    const common = left && b.has(left) ? left : right && a.has(right) ? right : undefined;
    if (common) {
      const writes = new LayerWrites();
      for (const step of paths[0].slice(0, a.get(common))) writes.merge(step);
      for (const step of paths[1].slice(0, b.get(common))) writes.merge(step);
      return { base, ...writes };
    }
    if (left?.writes) paths[0].push(left.writes);
    if (right?.writes) paths[1].push(right.writes);
    left = left?.parent?.deref();
    right = right?.parent?.deref();
  }
  return undefined;
}

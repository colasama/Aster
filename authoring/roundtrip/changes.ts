import { createHash } from "node:crypto";
import { validateProjectDocument } from "../../src/core/project/validation/document";
import type { Project } from "../../src/core/types";

// A string inside a collection names an item by ID. Only positional arrays (e.g. vectors)
// use numeric indices, so reordering layers or keyframes cannot redirect a pending edit.
type Path = (string | number)[];
export interface Change {
  path: Path;
  before?: unknown;
  beforeHash?: string;
  value?: unknown;
  after?: string | null;
  order?: true;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function keyed(items: unknown[]) {
  const result = new Map<string, unknown>();
  for (const item of items) {
    if (!record(item) || typeof item.id !== "string" || result.has(item.id)) return;
    result.set(item.id, item);
  }
  return result;
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function changes(previous: Project, next: Project): Change[] {
  const result: Change[] = [];
  function visit(path: Path, before: unknown, value: unknown) {
    if (before === value) return;
    if (record(before) && record(value)) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(value)])) {
        const a = own(before, key);
        const b = own(value, key);
        if (a !== b) visit([...path, key], a, b);
      }
      return;
    }
    if (Array.isArray(before) && Array.isArray(value)) {
      const oldItems = keyed(before);
      const newItems = oldItems && keyed(value);
      if (oldItems && newItems) {
        for (const [id, item] of oldItems) visit([...path, id], item, newItems.get(id));
        const existing = [...oldItems.keys()].filter((id) => newItems.has(id));
        const desired = [...newItems.keys()].filter((id) => oldItems.has(id));
        if (existing.some((id, i) => id !== desired[i]))
          result.push({ path, order: true, before: existing, value: desired });
        let after: string | null = null;
        for (const [id, item] of newItems) {
          if (!oldItems.has(id)) result.push({ path: [...path, id], after, value: item });
          after = id;
        }
        return;
      }
      if (before.length === value.length) {
        for (let i = 0; i < before.length; i++)
          if (before[i] !== value[i]) visit([...path, i], before[i], value[i]);
        return;
      }
    }
    // Deleting a layer must not duplicate an entire mesh or embedded media in the sidecar.
    if (
      (before && typeof before === "object") ||
      (typeof before === "string" && before.length > 512)
    )
      result.push({ path, beforeHash: hash(before), value });
    else result.push({ path, before, value });
  }
  visit([], previous, next);
  return result;
}

function own(parent: Record<string, unknown>, key: string) {
  return Object.hasOwn(parent, key) ? parent[key] : undefined;
}

export function child(parent: unknown, key: string | number): unknown {
  if (Array.isArray(parent))
    return typeof key === "string" ? parent.find((item) => item?.id === key) : parent[key];
  if (record(parent) && typeof key === "string") return own(parent, key);
}

function conflict(path: Path): never {
  throw new Error(`Source conflict at ${path.join(".")} (changed or missing target)`);
}

function reorder(items: unknown, { path, before, value }: Change) {
  if (!Array.isArray(items) || !Array.isArray(before) || !Array.isArray(value)) conflict(path);
  const byId = keyed(items);
  const ids = new Set(before);
  if (
    !byId ||
    ids.size !== value.length ||
    new Set(value).size !== ids.size ||
    value.some((id) => !ids.has(id) || !byId.has(id))
  )
    conflict(path);
  const current = [...byId.keys()].filter((id) => ids.has(id));
  if (current.every((id, i) => id === value[i])) return;
  if (current.some((id, i) => id !== before[i])) conflict(path);
  // Preserve externally added items in their slots.
  let index = 0;
  for (let i = 0; i < items.length; i++)
    if (ids.has(items[i].id)) items[i] = byId.get(value[index++]);
}

function apply(project: Project, change: Change) {
  const { path, before, beforeHash, value, after } = change;
  if (
    !Array.isArray(path) ||
    !path.length ||
    !path.every((key) => typeof key === "string" || Number.isSafeInteger(key))
  )
    throw new Error("Invalid override path");
  const key = path[path.length - 1];
  const parent = path.slice(0, -1).reduce<unknown>(child, project);
  if (!record(parent) && !Array.isArray(parent)) conflict(path);
  const current = child(parent, key);
  if (change.order) return reorder(current, change);
  if (
    current === value ||
    (typeof value === "object" && JSON.stringify(value) === JSON.stringify(current))
  )
    return;
  if (beforeHash ? current === undefined || hash(current) !== beforeHash : current !== before)
    conflict(path);
  if (Array.isArray(parent)) {
    if (typeof key === "number") {
      if (key < 0 || key >= parent.length || value === undefined) conflict(path);
      parent[key] = value;
    } else if (value === undefined) {
      parent.splice(parent.indexOf(current), 1);
    } else {
      if (!record(value) || value.id !== key || current !== undefined) conflict(path);
      const index = after === null ? -1 : parent.findIndex((item) => item.id === after);
      if (after !== null && index < 0) conflict(path);
      parent.splice(index + 1, 0, value);
    }
  } else if (typeof key !== "string") conflict(path);
  else if (value === undefined) delete parent[key];
  else
    Object.defineProperty(parent, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
}

export function applyChanges(current: Project, edits: Change[]): Project {
  const result = structuredClone(current);
  for (const change of edits) apply(result, change);
  return validateProjectDocument(result);
}

export function rebaseSource(previous: Project, edited: Project, current: Project): Project {
  const { commandLog, updatedAt, activeCompositionId } = previous;
  if (previous.id !== current.id) conflict(["id"]);
  const local = { ...edited, commandLog, updatedAt, activeCompositionId };
  // Navigation is local. Only change the default if removing or restoring its composition.
  const removed =
    previous.compositions.some((c) => c.id === current.activeCompositionId) &&
    !edited.compositions.some((c) => c.id === current.activeCompositionId);
  const restored =
    current.activeCompositionId === activeCompositionId &&
    !previous.compositions.some((c) => c.id === edited.activeCompositionId);
  if (removed || restored) local.activeCompositionId = edited.activeCompositionId;
  return previous === current ? local : applyChanges(current, changes(previous, local));
}

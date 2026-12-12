import { applyOperations, type Operation } from "../core/editing/operations";
import { truncateText } from "../core/layers/text-style";
import {
  copyRenderSnapshotIdentity,
  type RenderSnapshotIdentity,
} from "../core/rendering/render-snapshot";
import { visibleLayersAtTime } from "../core/scene/scene-evaluation";
import type { Composition, Id, Project } from "../core/types";

export interface ViewportTextEditSession {
  readonly snapshotScope: string;
  readonly draftRevision: number;
  readonly compositionId: Id;
  readonly historyBase: Project;
  readonly initialText: string;
  readonly layerId: Id;
  readonly value: string;
}

export interface ViewportTextEditCommit {
  readonly historyBase: Project;
  readonly operations: readonly Operation[];
}

export function beginViewportTextEdit(
  project: Project,
  composition: Composition,
  layerId: Id,
  time: number,
): ViewportTextEditSession | undefined {
  const layer = editableViewportTextLayer(composition, layerId, time);
  if (!layer) return undefined;
  const text = layer.text ?? "";
  return {
    snapshotScope: `text-draft:${crypto.randomUUID()}`,
    draftRevision: 0,
    compositionId: composition.id,
    historyBase: project,
    initialText: text,
    layerId,
    value: text,
  };
}

export function updateViewportTextEdit(
  session: ViewportTextEditSession,
  value: string,
): ViewportTextEditSession {
  const next = truncateText(value);
  if (next === session.value) return session;
  if (!Number.isSafeInteger(session.draftRevision + 1))
    throw new Error("Text draft revision exceeds the safe integer range");
  return { ...session, value: next, draftRevision: session.draftRevision + 1 };
}

export function viewportTextSnapshotIdentity(
  document: RenderSnapshotIdentity,
  project: Project,
  preview: Project,
  session: ViewportTextEditSession | undefined,
): RenderSnapshotIdentity {
  if (preview === project) return document;
  if (!session || session.historyBase !== project)
    throw new Error("Text preview does not belong to its document snapshot");
  return copyRenderSnapshotIdentity({
    snapshotScope: session.snapshotScope,
    projectRevision: session.draftRevision,
  });
}

/**
 * Builds a renderer-only snapshot. The editor project and undo history stay untouched until commit,
 * so autosave and other panels can never observe a half-finished source-text transaction.
 */
export function previewViewportTextEdit(
  project: Project,
  composition: Composition,
  time: number,
  session: ViewportTextEditSession | undefined,
): Project {
  if (!session || session.compositionId !== composition.id) return project;
  if (session.historyBase !== project) return project;
  if (project.activeCompositionId !== session.compositionId) return project;
  const layer = editableViewportTextLayer(composition, session.layerId, time);
  if (!layer || (layer.text ?? "") === session.value) return project;
  return applyOperations(project, [textContentOperation(session)]);
}

export function commitViewportTextEdit(
  session: ViewportTextEditSession,
): ViewportTextEditCommit | undefined {
  if (session.value === session.initialText) return undefined;
  return {
    historyBase: session.historyBase,
    operations: [textContentOperation(session)],
  };
}

export function canEditViewportText(composition: Composition, layerId: Id, time: number): boolean {
  return editableViewportTextLayer(composition, layerId, time) !== undefined;
}

function editableViewportTextLayer(composition: Composition, layerId: Id, time: number) {
  const layer = visibleLayersAtTime(composition, time).find(
    (candidate) => candidate.id === layerId,
  );
  return layer?.kind === "text" && !layer.locked ? layer : undefined;
}

function textContentOperation(session: ViewportTextEditSession): Operation {
  return { type: "setTextContent", layerId: session.layerId, text: session.value };
}

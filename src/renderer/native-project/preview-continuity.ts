import type { RenderSnapshotIdentity } from "../../core/rendering/render-snapshot";

export type PreviewGesture = { kind: "edit"; id: object } | { kind: "draft" | "scrub"; id: string };

export interface PreviewStream {
  gesture?: PreviewGesture | { kind: "playback"; id: object };
  output: string;
  snapshot: RenderSnapshotIdentity;
  time: number;
  project: object;
}

/** Governs presentation only. Each frame still requires its own authenticated snapshot. */
export function continuesPreview(previous: PreviewStream | undefined, next: PreviewStream) {
  const gesture = next.gesture;
  if (
    !gesture ||
    previous?.gesture?.kind !== gesture.kind ||
    previous.gesture.id !== gesture.id ||
    previous.output !== next.output
  )
    return false;

  // Draft revisions have distinct derived scopes within a single text editing session.
  if (gesture.kind === "draft")
    return (
      previous.time === next.time &&
      previous.snapshot.projectRevision === next.snapshot.projectRevision
    );
  if (previous.snapshot.snapshotScope !== next.snapshot.snapshotScope) return false;
  if (gesture.kind === "edit") return previous.time === next.time;
  // Scrubbing can reverse direction. Request order, not timeline order, governs presentation.
  return (
    previous.project === next.project &&
    previous.snapshot.projectRevision === next.snapshot.projectRevision
  );
}

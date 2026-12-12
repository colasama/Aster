import type { AntiAliasingMode } from "./anti-aliasing.js";
import type { NativeTextCaretLayout } from "./native-text-caret.js";
import type { RenderSnapshotIdentity } from "./render-snapshot.js";

import type { SceneObservation, SceneQuery, SceneUpdate } from "./scene-protocol.js";

// Electron serializes thrown IPC errors as messages. Retire only terminal producers.
export const PREVIEW_TERMINATED = "ASTER_PREVIEW_TERMINATED";

export interface NativePreviewDocument extends RenderSnapshotIdentity {
  projectDocument: string;
  runtimeAssets?: Array<{ relativePath: string; url: string }>;
}

export interface NativePreviewSnapshot extends NativePreviewDocument {
  compositionId: string;
  width: number;
  height: number;
  time: number;
  antiAliasing: AntiAliasingMode;
  visualization: string;
  selectedLayerId?: string;
  editingLayerId?: string;
  memoryBudgetMb: number;
}

export interface NativePreviewDescriptor {
  generation: number;
  fontGeneration: number;
  caretLayout?: NativeTextCaretLayout;
  width: number;
  height: number;
  source: {
    kind: "project";
    authored_sha256: string;
    runtime_sha256: string;
    scope: string;
    revision: number;
    composition_id: string;
  };
  adapter: Record<string, unknown>;
}

export interface DesktopNativePreview {
  available(): Promise<boolean>;
  open(snapshot: NativePreviewSnapshot): Promise<{ id: string; ready: NativePreviewDescriptor }>;
  replace(id: string, snapshot: NativePreviewSnapshot): Promise<NativePreviewDescriptor>;
  applyChanges(id: string, update: SceneUpdate): Promise<NativePreviewDescriptor | null>;
  query(id: string, query: SceneQuery): Promise<SceneObservation | null>;
  present(
    id: string,
    time: number,
    request: number,
  ): Promise<{ sequence: number; render_and_share_ms: number }>;
  capture(
    id: string,
    generation: number,
    time: number,
    format: "png" | "rgba",
  ): Promise<Uint8Array<ArrayBuffer>>;
  fontGeneration(id: string): Promise<number>;
  close(id: string): Promise<void>;
}

export interface NativePreviewDelivery<Frame = unknown> {
  channel: "aster-native-preview";
  id: string;
  request: number;
  sequence: number;
  generation: number;
  time: number;
  width: number;
  height: number;
  source: NativePreviewDescriptor["source"];
  frame: Frame;
}

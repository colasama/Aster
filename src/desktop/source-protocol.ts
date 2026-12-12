/** Offsets address UTF-16 source text. Lines and columns start at one. */
export interface SourceLocation {
  file: string;
  line: number;
  column: number;
  start: number;
  end: number;
  compositionId: string;
  layerId?: string;
  path?: string;
}

export interface SourceSummary {
  root: string;
  bundle: string;
  revision: string;
  name: string;
  compositions: number;
  layers: number;
  files: string[];
  overrides: number;
  merged?: boolean;
}

export interface SourceFile {
  file: string;
  text: string;
  locations: SourceLocation[];
}

export interface SourceBatch {
  compositionId: string;
  operations: readonly unknown[];
}

export type SourceEdit =
  | { type: "sync"; revision: string; batches: SourceBatch[]; unmerged?: boolean }
  | { type: "restore"; revision: string; compositions: unknown[]; unmerged?: boolean }
  | { type: "replace"; revision: string; document: unknown; unmerged?: boolean }
  | { type: "edit"; revision: string; file: string; text: string };

export type SourceRequest = { root: string } & (
  | { type: "check" | "init" }
  | { type: "build"; revision?: string }
  | { type: "inspect"; compositionId?: string; layerId?: string; offset: number }
  | { type: "convert"; bundle: string }
  | { type: "snapshot"; destination: string }
  | { type: "create"; document: unknown; previousBundle?: string }
  | { type: "fork"; previousRoot: string; revision: string }
  | { type: "read"; revision: string; file?: string; compositionId?: string; layerId?: string }
  | SourceEdit
);

export interface SourceItem {
  id: string;
  name: string;
  kind: string;
  compositionId?: string;
  layers?: number;
  file?: string;
  line?: number;
}

export interface SourceResult extends SourceSummary {
  items?: SourceItem[];
  nextOffset?: number;
  source?: SourceFile;
}

export interface SourceDesktopApi {
  request(request: SourceRequest): Promise<SourceResult>;
  watch(root: string | null): Promise<void>;
  onChanged(listener: (root: string) => void): () => void;
  isSource(root: string): Promise<boolean>;
}

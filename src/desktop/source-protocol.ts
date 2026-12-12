import type { SourceApi } from "../core/session/source-protocol.js";

export type * from "../core/session/source-protocol.js";
export interface SourceDesktopApi extends Required<SourceApi> {
  isSource(root: string): Promise<boolean>;
}

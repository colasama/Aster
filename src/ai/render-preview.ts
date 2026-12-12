import type { NativePreviewDocument } from "../core/rendering/native-preview-protocol.js";
import type { ContactSheet, ContactSheetRequest } from "./contact-sheet-spec.js";
import type { editErrorData } from "./edit-limits.js";
import type { PreviewOptions } from "./preview-options.js";

export type SampleRequest = NativePreviewDocument & {
  options: PreviewOptions;
} & ({ times: readonly number[] } | { sheet: ContactSheetRequest });

export interface SceneInspection {
  projectDocument: string;
  compositionId: string;
  revision: number;
  time: number;
}

export type SampleReply<T> = { result: T } | { error: ReturnType<typeof editErrorData> };

export interface DesktopSamples {
  inspect(id: string, request: SceneInspection): Promise<SampleReply<unknown[]>>;
  sample(
    id: string,
    request: SampleRequest,
  ): Promise<SampleReply<AgentRenderedPreviewFrame[] | AgentContactSheet>>;
  cancel(id: string): Promise<void>;
}

export interface AgentPreviewMeasurements {
  activeLayerCount: number;
  averageLuminance: number;
  minimumLuminance: number;
  maximumLuminance: number;
  visiblePixelRatio: number;
  emptyFrame: boolean;
  differenceFromPrevious?: number;
}

export interface AgentRenderedPreviewFrame {
  time: number;
  renderId: string;
  mimeType: "image/png";
  data: string;
  width: number;
  height: number;
  measurements: AgentPreviewMeasurements;
}

export interface AgentContactSheet extends ContactSheet {
  samples: Array<{ time: number } & AgentPreviewMeasurements>;
}

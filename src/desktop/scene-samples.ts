import type { ContactSheetRequest } from "../ai/contact-sheet-spec";
import type { PreviewOptions } from "../ai/preview-options";
import type { RenderSnapshotIdentity } from "../core/rendering/render-snapshot";
import type { Project } from "../core/types";
import { previewDocument } from "../renderer/native-project/preview-document";

async function sample(
  project: Project,
  snapshot: RenderSnapshotIdentity,
  request: { times: readonly number[] } | { sheet: ContactSheetRequest },
  signal: AbortSignal,
  options: PreviewOptions = {},
) {
  const api = window.asterDesktop?.samples;
  if (!api) throw new Error("Native sampling is unavailable");
  signal.throwIfAborted();
  const document = await previewDocument(project);
  signal.throwIfAborted();
  const id = crypto.randomUUID();
  const cancel = () => void api.cancel(id);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await api.sample(id, {
      ...snapshot,
      ...request,
      options,
      ...document,
    });
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function renderAgentPreview(
  project: Project,
  snapshot: RenderSnapshotIdentity,
  times: readonly number[],
  signal: AbortSignal,
  options?: PreviewOptions,
) {
  const result = await sample(project, snapshot, { times }, signal, options);
  if (!Array.isArray(result)) throw new Error("Expected preview frames");
  return result;
}

export async function renderAgentContactSheet(
  project: Project,
  snapshot: RenderSnapshotIdentity,
  sheet: ContactSheetRequest,
  signal: AbortSignal,
  options?: PreviewOptions,
) {
  const result = await sample(project, snapshot, { sheet }, signal, options);
  if (Array.isArray(result)) throw new Error("Expected a contact sheet");
  return result;
}

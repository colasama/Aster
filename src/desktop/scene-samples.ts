import type { ContactSheetRequest } from "../ai/contact-sheet-spec";
import type { PreviewOptions } from "../ai/preview-options";
import type { RenderSnapshotIdentity } from "../core/rendering/render-snapshot";
import type { Project } from "../core/types";
import { projectDocumentWithMediaImports } from "../importers/media-import-persistence-capture";
import { previewProjectClosure } from "../renderer/native-project/preview-project";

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
  const closure = previewProjectClosure(project, project.activeCompositionId);
  const document = await projectDocumentWithMediaImports(closure, "native");
  signal.throwIfAborted();
  const id = crypto.randomUUID();
  const cancel = () => void api.cancel(id);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await api.sample(id, {
      ...snapshot,
      ...request,
      options,
      projectDocument: JSON.stringify(document),
      runtimeAssets: closure.sources.flatMap((asset) =>
        asset.relativePath && asset.runtimeUrl?.startsWith("aster-asset:")
          ? [{ relativePath: asset.relativePath, url: asset.runtimeUrl }]
          : [],
      ),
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

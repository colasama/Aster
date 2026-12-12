import type { Project } from "../../core/types";
import { projectDocumentWithMediaImports } from "../../importers/media-import-persistence-capture";
import { previewProjectClosure } from "./preview-project";

/** Desktop preview and one-shot sampling admit the same reachable assets. */
export async function previewDocument(
  project: Project,
  compositionId = project.activeCompositionId,
) {
  const closure = previewProjectClosure(project, compositionId);
  const document = await projectDocumentWithMediaImports(closure, "native");
  return {
    projectDocument: JSON.stringify(document),
    runtimeAssets: closure.sources.flatMap((asset) =>
      asset.relativePath && asset.runtimeUrl?.startsWith("aster-asset:")
        ? [{ relativePath: asset.relativePath, url: asset.runtimeUrl }]
        : [],
    ),
  };
}

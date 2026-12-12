import { validateProjectDocument } from "../../src/core/project/validation/document";
import type { SourceLocation } from "../../src/core/session/source-protocol";
import type { Project } from "../../src/core/types";
import { literalGraph } from "./literals";
import { sourceLocations } from "./locations";
import { compileGraph } from "./modules";
import { evaluateGraph } from "./runtime";

export { getSdkDeclaration } from "./declarations";
export { checkSourceTypes } from "./typecheck";

export async function compileSource(
  files: Record<string, string>,
): Promise<{ project: Project; locations: SourceLocation[] }> {
  const graph = compileGraph(files);
  const result = literalGraph(graph) ?? (await evaluateGraph(graph));
  const project = validateProjectDocument(result.project);
  const compositions = new Set<string>();
  for (const composition of project.compositions) {
    if (compositions.has(composition.id))
      throw new Error(`Duplicate composition key: ${composition.id}`);
    compositions.add(composition.id);
  }
  return { project, locations: sourceLocations(project, result.origins, graph.modules) };
}

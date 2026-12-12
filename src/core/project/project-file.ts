import { copySourceWithoutRuntimeUrl } from "../media/footage-source";
import type { Project } from "../types";

export { validateProjectDocument } from "./validation/document";
export function serializeProject(project: Project): string {
  return `${JSON.stringify(projectDocumentForPersistence(project), null, 2)}\n`;
}

export function projectDocumentForPersistence(project: Project): Project {
  return {
    ...project,
    compositions: structuredClone(project.compositions),
    sources: project.sources.map(copySourceWithoutRuntimeUrl),
    ...(project.fonts ? { fonts: project.fonts.map((font) => ({ ...font })) } : {}),
    folders: project.folders.map((folder) => ({ ...folder })),
    itemFolderIds: { ...project.itemFolderIds },
    commandLog: project.commandLog.map((entry) => ({ ...entry })),
  };
}

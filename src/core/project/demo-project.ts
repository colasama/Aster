import iris from "../../../examples/iris/project";
import { createId, type Project } from "../types";
export function createDemoProject(): Project {
  return { ...structuredClone(iris), id: createId(), updatedAt: new Date().toISOString() };
}

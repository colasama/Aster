import iris from "../../../examples/iris/project";
import {
  type Composition,
  createId,
  createTransform,
  type Layer,
  type Project,
  setLayerSizeAndCenterAnchor,
} from "../types";

import { CURRENT_PROJECT_SCHEMA_VERSION } from "./project-schema";

function layer(base: Pick<Layer, "name" | "kind" | "color" | "size"> & Partial<Layer>): Layer {
  const created: Layer = {
    id: createId(),
    parentId: undefined,
    visible: true,
    solo: false,
    locked: false,
    threeDimensional: false,
    motionBlur: false,
    inPoint: 0,
    outPoint: 12,
    blendMode: "normal",
    transform: createTransform([1920, 1080, 0]),
    effects: [],
    ...base,
  };
  setLayerSizeAndCenterAnchor(created, created.size);
  return created;
}

export function createDemoProject(): Project {
  return { ...structuredClone(iris), id: createId(), updatedAt: new Date().toISOString() };
}

export function createBlankComposition(name = "Composition 1"): Composition {
  return {
    id: createId(),
    name,
    width: 1920,
    height: 1080,
    frameRate: { numerator: 30, denominator: 1 },
    duration: 10,
    workArea: { start: 0, end: 10 },
    // An empty composition is legal; the opaque canvas composites transparency over black.
    background: [0, 0, 0, 1],
    motionBlur: {
      enabled: false,
      shutterAngle: 180,
      shutterPhase: -90,
      samplesPerFrame: 8,
      adaptiveSampleLimit: 32,
    },
    layers: [],
  };
}

/** Starter backdrop for a brand-new project; additional compositions stay empty. */
function createBackdropLayer(composition: Composition): Layer {
  return layer({
    name: "Background",
    kind: "shape",
    color: [0.015, 0.018, 0.028, 1],
    size: [composition.width, composition.height],
    shape: {
      kind: "rectangle",
      roundness: 0,
      strokeWidth: 0,
      strokeColor: [1, 1, 1, 1],
      fillMode: "solid",
      gradientColor: [0.2, 0.45, 1, 1],
      gradientAngle: 0,
      dashLength: 0,
      dashGap: 0,
      lineCap: "round",
      lineJoin: "round",
    },
    outPoint: composition.duration,
    transform: createTransform([composition.width / 2, composition.height / 2, 0]),
  });
}

export function createBlankProject(): Project {
  const composition = createBlankComposition();
  composition.layers = [createBackdropLayer(composition)];
  return {
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    id: createId(),
    name: "Untitled Project",
    activeCompositionId: composition.id,
    compositions: [composition],
    sources: [],
    folders: [],
    itemFolderIds: {},
    commandLog: [],
    updatedAt: new Date().toISOString(),
  };
}

export function activeComposition(project: Project): Composition {
  return (
    project.compositions.find((composition) => composition.id === project.activeCompositionId) ??
    project.compositions[0]
  );
}

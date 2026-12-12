/** Incremental changes can only address records of an already admitted scene. */
export interface SceneUpdate {
  generation: number;
  baseRevision: number;
  revision: number;
  payload: string;
}

export interface SceneGeometry {
  id: string;
  visible: boolean;
  localTime: number;
  sourceTime: number;
  width: number;
  height: number;
  corners: [number, number][];
  transform: {
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
    anchor: [number, number, number];
    opacity: number;
  };
}

export interface SceneQuery {
  generation: number;
  time: number;
  ids: string[];
  compositionId?: string;
  pickBoxes?: boolean;
}

export interface SceneObservation {
  generation: number;
  revision: number;
  composition_id: string;
  time: number;
  geometry: SceneGeometry[];
  visibleLayerIds: string[];
  /** Front to back in composition pixels. An empty list is an authoritative miss. */
  pickBoxes?: { id: string; corners: [number, number][] }[];
}

export const MAX_CHANGE_BYTES = 8 * 1024 * 1024;

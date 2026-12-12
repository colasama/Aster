import type { SceneGeometry, SceneObservation } from "../../core/rendering/scene-protocol";
import { createDefaultEvaluatedCamera } from "../../core/scene/camera-settings";
import { evaluateWorldTransform, visibleLayersAtTime } from "../../core/scene/scene-evaluation";

import type { Composition, Project } from "../../core/types";

import { evaluateSceneCamera } from "../../renderer/scene/scene-camera";

import { hitTestOutline, hitTestSceneLayerAtPoint } from "../../viewport/transform-3d-interaction";

export interface ViewportScene {
  geometry: ReadonlyMap<string, SceneGeometry>;
  visible: ReadonlySet<string>;
  pickBoxes: SceneObservation["pickBoxes"];
}

export function selectedMembers(
  composition: Composition,
  selection: readonly string[],
  time: number,
  threeDimensional: boolean,
  scene?: ViewportScene,
) {
  if (!selection.length) return [];
  const visible =
    scene?.visible ?? new Set(visibleLayersAtTime(composition, time).map((layer) => layer.id));
  const order = new Map(selection.map((id, index) => [id, index]));
  return composition.layers
    .filter(
      (layer) =>
        order.has(layer.id) &&
        visible.has(layer.id) &&
        layer.threeDimensional === threeDimensional &&
        layer.kind !== "audio" &&
        layer.kind !== "camera" &&
        layer.kind !== "light" &&
        layer.kind !== "adjustment",
    )
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .map((layer) => {
      const geometry = scene?.geometry.get(layer.id);
      return {
        layer,
        geometry,
        world: geometry?.transform ?? evaluateWorldTransform(layer, composition, time),
        parentWorld: layer.parentId ? scene?.geometry.get(layer.parentId)?.transform : undefined,
      };
    });
}

export function hitTestLayer(
  composition: Composition,
  project: Project,
  time: number,
  x: number,
  y: number,
  scene?: ViewportScene,
) {
  if (scene?.pickBoxes) {
    const hit = scene.pickBoxes.find((box) => hitTestOutline([x, y], box.corners, 2));
    return hit ? composition.layers.find((layer) => layer.id === hit.id) : undefined;
  }
  const camera =
    evaluateSceneCamera(composition, time) ??
    createDefaultEvaluatedCamera(composition.width, composition.height);
  return hitTestSceneLayerAtPoint(composition, project, time, [x, y], camera);
}

export function rotateViewportPoint(x: number, y: number, degrees: number): [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [
    x * Math.cos(radians) - y * Math.sin(radians),
    x * Math.sin(radians) + y * Math.cos(radians),
  ];
}

export function safeScaleRatio(value: number, origin: number): number {
  return Math.abs(origin) < 0.5 ? 1 : value / origin;
}

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 100;
  const sign = value < 0 ? -1 : 1;
  return sign * Math.max(0.1, Math.min(10_000, Math.abs(value)));
}

export function viewportCssMatrix(
  transform: {
    position: readonly number[];
    rotation: readonly number[];
    scale: readonly number[];
    anchor: readonly number[];
  },
  zoom: number,
): string {
  const radians = (transform.rotation[2] * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const scaleX = transform.scale[0] / 100;
  const scaleY = transform.scale[1] / 100;
  const a = cosine * scaleX;
  const b = sine * scaleX;
  const c = -sine * scaleY;
  const d = cosine * scaleY;
  const e = (transform.position[0] - a * transform.anchor[0] - c * transform.anchor[1]) * zoom;
  const f = (transform.position[1] - b * transform.anchor[0] - d * transform.anchor[1]) * zoom;
  return `matrix(${a}, ${b}, ${c}, ${d}, ${e}, ${f})`;
}

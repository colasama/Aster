import {
  activeCameraLayerAtTime,
  createDefaultCameraSettings,
  type EvaluatedCamera,
  evaluateCameraSettings,
} from "../../core/scene/camera-settings";
import { evaluateWorldTransform } from "../../core/scene/scene-evaluation";
import type { Composition } from "../../core/types";

export function evaluateSceneCamera(
  composition: Composition,
  time: number,
): EvaluatedCamera | undefined {
  const layer = activeCameraLayerAtTime(composition, time);
  if (!layer) return undefined;
  const settings =
    layer.camera ?? createDefaultCameraSettings(composition.width, composition.height);
  const transform = evaluateWorldTransform(layer, composition, time);
  return evaluateCameraSettings(settings, transform, time, composition.width);
}

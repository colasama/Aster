import { effects } from "../../plugins";
import type { Operation } from "../core/editing/operations";
import type { Layer } from "../core/types";
import { createEffect } from "./registry";

export type LayerStyleType = keyof typeof effects.styles;
export const LAYER_STYLE_TYPES = Object.keys(effects.styles) as LayerStyleType[];

export function canAddLayerStyle(layers: readonly Layer[]): boolean {
  return (
    layers.length > 0 &&
    layers.every(
      (layer) =>
        !layer.locked && !["audio", "null", "camera", "light", "adjustment"].includes(layer.kind),
    )
  );
}

export function addLayerStyleOperations(
  layers: readonly Layer[],
  type: LayerStyleType,
): Operation[] {
  if (!canAddLayerStyle(layers)) return [];
  return layers.map((layer) => {
    const effect = createEffect(type);
    Object.assign(effect.parameters, effects.styles[type]);
    return { type: "addEffect", layerId: layer.id, effect };
  });
}

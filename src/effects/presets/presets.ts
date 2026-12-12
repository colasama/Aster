import { effects } from "../../../plugins";
import type { EffectPreset } from "../../../plugins/api";
import type { Effect } from "../../core/types";
import { createEffect, EFFECT_BY_TYPE } from "../registry";
export const LOOK_PRESETS = effects.presets;
export function createEffectsFromPreset(preset: EffectPreset): Effect[] {
  return preset.effects.map((entry) => {
    const definition = EFFECT_BY_TYPE.get(entry.type);
    if (!definition) throw new Error(`Unknown preset effect: ${entry.type}`);
    const effect = createEffect(entry.type);
    for (const [key, requested] of Object.entries(entry.parameters ?? {})) {
      const parameter = definition.parameters.find((candidate) => candidate.key === key);
      if (!parameter) throw new Error(`Unknown preset parameter: ${entry.type}.${key}`);
      effect.parameters[key] = clamp(requested, parameter.min, parameter.max);
    }
    return effect;
  });
}

function clamp(value: number, minimum?: number, maximum?: number): number {
  if (!Number.isFinite(value)) throw new Error("Preset parameters must be finite");
  return Math.max(minimum ?? -Infinity, Math.min(maximum ?? Infinity, value));
}

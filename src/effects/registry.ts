import { effects } from "../../plugins";
import { createId, type Effect } from "../core/types";
import type { EffectDefinition } from "./types";

export const EFFECT_REGISTRY = effects.definitions;
const bundled = new Map(EFFECT_REGISTRY.map((definition) => [definition.type, definition]));
export const EFFECT_BY_TYPE = new Map(bundled);

export function replacePluginEffectDefinitions(definitions: readonly EffectDefinition[]): void {
  EFFECT_BY_TYPE.clear();
  for (const [id, definition] of bundled) EFFECT_BY_TYPE.set(id, definition);
  for (const definition of definitions) {
    if (!bundled.has(definition.type)) EFFECT_BY_TYPE.set(definition.type, definition);
  }
}

export function createEffect(type: string): Effect {
  const definition = EFFECT_BY_TYPE.get(type);
  if (!definition) throw new Error(`Unknown effect type: ${type}`);
  return {
    id: createId(),
    type,
    name: definition.name,
    enabled: true,
    parameters: Object.fromEntries(
      definition.parameters.map((parameter) => [parameter.key, parameter.defaultValue]),
    ),
  };
}

export function effectCategories(): string[] {
  return [...new Set([...EFFECT_BY_TYPE.values()].map((effect) => effect.category))];
}

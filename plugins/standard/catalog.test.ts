import { expect, it } from "vitest";
import { standardEffects } from "./index";

const definitions = new Map(standardEffects.definitions.map((effect) => [effect.type, effect]));

it("declares unique effect and parameter keys with valid defaults", () => {
  expect(definitions.size).toBe(standardEffects.definitions.length);
  for (const { type, parameters } of definitions.values()) {
    expect(type).toMatch(/^[a-z][a-z0-9-]+$/);
    expect(new Set(parameters.map((parameter) => parameter.key)).size, type).toBe(
      parameters.length,
    );
    for (const { key, defaultValue, min, max } of parameters) {
      expect(Number.isFinite(defaultValue), `${type}.${key}`).toBe(true);
      expect(defaultValue).toBeGreaterThanOrEqual(min ?? -Infinity);
      expect(defaultValue).toBeLessThanOrEqual(max ?? Infinity);
    }
  }
});

it("resolves presets against the standard pack without host registration", () => {
  const presets = standardEffects.presets;
  expect(new Set(presets.map((preset) => preset.id)).size).toBe(presets.length);
  for (const { id, effects } of presets) {
    expect(effects.length, id).toBeGreaterThan(0);
    for (const { type, parameters } of effects) {
      const definition = definitions.get(type);
      expect(definition, `${id}: ${type}`).toBeDefined();
      for (const [key, value] of Object.entries(parameters ?? {})) {
        expect(
          definition?.parameters.some((parameter) => parameter.key === key),
          `${id}: ${type}.${key}`,
        ).toBe(true);
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  }
});

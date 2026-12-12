import { EFFECT_REGISTRY } from "../effects/registry";
import {
  boundedInteger,
  boundedResult,
  optionalString,
  stringValue,
} from "./application-tool-values";
import {
  AI_COMMAND_SCHEMA_VERSION,
  commandIndex,
  getCommandDescriptors,
  searchCommandDescriptors,
} from "./command-registry";
export function searchCapabilities(input: Record<string, unknown>) {
  const query = stringValue(input.query, "query", true);
  const category = optionalString(input.category, "category");
  const limit = boundedInteger(input.limit, "limit", 1, 24, 12);
  const commands = searchCommandDescriptors(query, category, limit);
  const effects = query.trim() ? matchingEffects(query).slice(0, 8) : [];
  return {
    schemaVersion: AI_COMMAND_SCHEMA_VERSION,
    commands: commands.map((descriptor) => ({
      name: descriptor.name,
      category: descriptor.category,
      description: descriptor.description,
      risk: descriptor.risk,
    })),
    ...(effects.length
      ? {
          effects: effects.map((effect) => ({
            type: effect.type,
            name: effect.name,
            category: effect.category,
          })),
        }
      : {}),
    ...(commands.length === 0 || !query.trim()
      ? {
          index: commandIndex(category),
          hint: "Load exact schemas with describe {topic:'commands', names}; list effect types with describe {topic:'effects'}; bulk edits use execute_aster_code (describe {topic:'script'}).",
        }
      : {}),
  };
}

export function listEffects(input: Record<string, unknown>) {
  const query = optionalString(input.query, "query");
  const category = optionalString(input.category, "category");
  const offset = boundedInteger(input.offset, "offset", 0, Number.MAX_SAFE_INTEGER, 0);
  const limit = boundedInteger(input.limit, "limit", 1, 48, 24);
  const matches = (query ? matchingEffects(query) : EFFECT_REGISTRY).filter(
    (effect) => !category || effect.category.toLocaleLowerCase() === category.toLocaleLowerCase(),
  );
  return boundedResult({
    total: matches.length,
    categories: [...new Set(EFFECT_REGISTRY.map((effect) => effect.category))],
    items: matches.slice(offset, offset + limit).map((effect) => ({
      type: effect.type,
      name: effect.name,
      category: effect.category,
      description: effect.description,
      parameters: effect.parameters.map((parameter) => ({
        key: parameter.key,
        kind: parameter.kind,
        default: parameter.defaultValue,
        ...(parameter.min === undefined ? {} : { min: parameter.min }),
        ...(parameter.max === undefined ? {} : { max: parameter.max }),
        ...(parameter.options ? { options: parameter.options } : {}),
      })),
    })),
  });
}

export function commandSchemas(input: Record<string, unknown>) {
  if (!Array.isArray(input.names) || input.names.length === 0 || input.names.length > 12)
    throw new Error("names must contain 1 through 12 command names");
  const names = input.names.map((name) => stringValue(name, "name"));
  return boundedResult({
    schemaVersion: AI_COMMAND_SCHEMA_VERSION,
    commands: getCommandDescriptors(names),
  });
}

function matchingEffects(query: string) {
  const terms = query
    .toLocaleLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((term) => term.length > 1);
  return EFFECT_REGISTRY.map((effect, index) => {
    const type = effect.type.toLocaleLowerCase();
    const title = `${effect.name} ${effect.category}`.toLocaleLowerCase();
    const description = effect.description.toLocaleLowerCase();
    let score = 0;
    for (const term of terms)
      score += type.includes(term)
        ? 3
        : title.includes(term)
          ? 2
          : description.includes(term)
            ? 1
            : 0;
    return { effect, score, index };
  })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map((entry) => entry.effect);
}

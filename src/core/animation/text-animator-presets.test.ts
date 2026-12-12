import { describe, expect, it } from "vitest";
import { staticValue } from "../types";
import {
  BUILT_IN_TEXT_PRESETS,
  createTextAnimatorPreset,
  exportTextAnimatorPreset,
  importTextAnimatorPreset,
  instantiateTextAnimatorPreset,
  parseUserPresets,
} from "./text-animator-presets";
import type { TextAnimatorGroup } from "./text-animator-stack";

function animatedGroup(): TextAnimatorGroup {
  return {
    id: "group-1",
    name: "Fade",
    enabled: true,
    randomSeed: 0,
    selectors: [
      {
        id: "selector-1",
        name: "Range Selector 1",
        kind: "range",
        enabled: true,
        mode: "add",
        amount: staticValue(100),
        basedOn: "characters",
        units: "percentage",
        start: {
          mode: "animated",
          keyframes: [
            { id: "key-1", time: 4, value: 0, interpolation: "linear" },
            { id: "key-2", time: 6, value: 100, interpolation: "linear" },
          ],
        },
        end: staticValue(100),
        offset: staticValue(0),
        shape: "square",
        smoothness: staticValue(100),
        easeHigh: staticValue(0),
        easeLow: staticValue(0),
        randomizeOrder: false,
        randomSeed: 0,
      },
    ],
    properties: { opacity: staticValue(0) },
  };
}

describe("instantiateTextAnimatorPreset", () => {
  it("shifts keyframes so the earliest lands at the requested time", () => {
    const [group] = instantiateTextAnimatorPreset(
      { id: "p", name: "P", category: "entrance", builtIn: false, groups: [animatedGroup()] },
      10,
    );
    const start = group?.selectors[0];
    if (start?.kind !== "range" || start.start.mode !== "animated")
      throw new Error("expected animated start");
    expect(start.start.keyframes.map((keyframe) => keyframe.time)).toEqual([10, 12]);
  });

  it("regenerates group, selector and keyframe ids", () => {
    const preset = {
      id: "p",
      name: "P",
      category: "entrance" as const,
      builtIn: false,
      groups: [animatedGroup()],
    };
    const [first] = instantiateTextAnimatorPreset(preset, 0);
    const [second] = instantiateTextAnimatorPreset(preset, 0);
    expect(first?.id).not.toBe("group-1");
    expect(first?.id).not.toBe(second?.id);
    expect(first?.selectors[0]?.id).not.toBe("selector-1");
    const start = first?.selectors[0];
    if (start?.kind !== "range" || start.start.mode !== "animated")
      throw new Error("expected animated start");
    expect(start.start.keyframes[0]?.id).not.toBe("key-1");
  });
});

describe("createTextAnimatorPreset", () => {
  it("rebases keyframes relative to the earliest keyframe", () => {
    const preset = createTextAnimatorPreset("My preset", [animatedGroup()]);
    const selector = preset.groups[0]?.selectors[0];
    if (selector?.kind !== "range" || selector.start.mode !== "animated")
      throw new Error("expected animated start");
    expect(selector.start.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 2]);
  });
});

describe("user preset storage", () => {
  it("returns an empty list for malformed input", () => {
    expect(parseUserPresets("not json")).toEqual([]);
    expect(parseUserPresets('{"version":1}')).toEqual([]);
    expect(parseUserPresets('{"version":1,"presets":[{"name":"x"}]}')).toEqual([]);
  });

  it("exports and imports a single preset file", () => {
    const source = BUILT_IN_TEXT_PRESETS[0];
    if (!source) throw new Error("expected built-in presets");
    const imported = importTextAnimatorPreset(exportTextAnimatorPreset(source));
    expect(imported?.name).toBe(source.name);
    expect(imported?.builtIn).toBe(false);
  });
});

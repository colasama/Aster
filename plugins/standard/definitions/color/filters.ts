import type { EffectDefinition } from "../../../api";
import { choice, color, number, percent } from "../../parameter-builders";

export const COLOR_FILTERS_EFFECTS: EffectDefinition[] = [
  {
    type: "fill",
    name: "Fill",
    category: "Color Correction",
    description: "Replace layer color while preserving alpha.",
    execution: "fused-pixel",
    parameters: [color("color", "Color", 0x4d80ff), percent("opacity", "Blend", 100)],
  },
  {
    type: "invert",
    name: "Invert",
    category: "Channel",
    description: "Invert RGB or an individual color channel.",
    execution: "fused-pixel",
    parameters: [
      choice("channel", "Channel", ["RGB", "Red", "Green", "Blue"]),
      percent("blend", "Blend With Original", 100),
    ],
  },
  {
    type: "threshold",
    name: "Threshold",
    category: "Color Correction",
    description: "Convert luminance to a controllable two-tone image.",
    execution: "fused-pixel",
    parameters: [
      number("level", "Threshold Level", 0.5, 0, 1, 0.001),
      number("smoothness", "Edge Softness", 0.02, 0, 0.5, 0.001),
    ],
  },
];

import type { EffectDefinition } from "../../../api";
import { choice, color, number } from "../../parameter-builders";

export const COMPOSITING_KEYS_EFFECTS: EffectDefinition[] = [
  {
    type: "chroma-key",
    name: "Chroma Key",
    category: "Keying",
    description: "GPU chroma key with spill suppression.",
    execution: "fused-pixel",
    parameters: [
      color("keyColor", "Key Color", 0x00ff65),
      number("tolerance", "Tolerance", 0.18, 0, 1, 0.01),
      number("softness", "Softness", 0.08, 0, 1, 0.01),
      number("spill", "Spill Suppression", 0.6, 0, 1, 0.01),
    ],
  },
  {
    type: "luma-key",
    name: "Luma Key",
    category: "Keying",
    description: "Key pixels by luminance range.",
    execution: "fused-pixel",
    parameters: [
      choice("mode", "Key Type", ["Key Darker", "Key Brighter"]),
      number("threshold", "Threshold", 0.5, 0, 1, 0.01),
      number("softness", "Softness", 0.1, 0, 1, 0.01),
    ],
  },
  {
    type: "spill-suppressor",
    name: "Advanced Spill Suppressor",
    category: "Keying",
    description: "Remove green or blue screen contamination.",
    execution: "fused-pixel",
    parameters: [
      choice("color", "Key Color", ["Green", "Blue"]),
      number("amount", "Amount", 1, 0, 2, 0.01),
      number("range", "Range", 0.5, 0, 1, 0.01),
    ],
  },
];

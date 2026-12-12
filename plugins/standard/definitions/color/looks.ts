import type { EffectDefinition } from "../../../api";
import { angle, choice, number, percent } from "../../parameter-builders";

export const COLOR_LOOKS_EFFECTS: EffectDefinition[] = [
  {
    type: "looks-color-lab",
    name: "Looks Color Lab",
    category: "Looks",
    description: "Filmic all-in-one grading with GPU-fused controls.",
    execution: "fused-pixel",
    parameters: [
      number("temperature", "Temperature", 0, -1, 1, 0.01),
      number("tint", "Tint", 0, -1, 1, 0.01),
      number("exposure", "Exposure", 0, -8, 8, 0.05, "EV"),
      number("contrast", "Filmic Contrast", 1.08, 0, 3, 0.01),
      number("pivot", "Contrast Pivot", 0.42, 0, 1, 0.01),
      number("saturation", "Saturation", 1, 0, 3, 0.01),
      number("vibrance", "Vibrance", 0.15, -1, 1, 0.01),
      number("lift", "Lift", 0, -1, 1, 0.01),
      number("gamma", "Gamma", 1, 0.1, 4, 0.01),
      number("gain", "Gain", 1, 0, 8, 0.01),
      number("fade", "Film Fade", 0, 0, 1, 0.01),
      number("vignette", "Vignette", 0.22, 0, 2, 0.01),
      number("grain", "Film Grain", 0.04, 0, 1, 0.005),
      number("bloom", "Bloom", 0.35, 0, 4, 0.01),
    ],
  },
  {
    type: "film-emulation",
    name: "Film Emulation",
    category: "Looks",
    description: "Filmic shoulder, toe, grain, halation, and gate weave.",
    execution: "multi-pass",
    parameters: [
      choice("stock", "Film Stock", ["Neutral 250D", "Warm 500T", "Reversal", "Bleach Bypass"]),
      number("strength", "Strength", 1, 0, 2, 0.01),
      number("grain", "Grain", 0.08, 0, 1, 0.005),
      number("halation", "Halation", 0.18, 0, 2, 0.01),
      number("weave", "Gate Weave", 0, 0, 10, 0.1, "px"),
    ],
  },
  {
    type: "split-tone",
    name: "Split Tone",
    category: "Looks",
    description: "Independent shadow and highlight tinting.",
    execution: "fused-pixel",
    parameters: [
      angle("shadowHue", "Shadow Hue", 220),
      number("shadowAmount", "Shadow Amount", 0.12, 0, 1, 0.01),
      angle("highlightHue", "Highlight Hue", 38),
      number("highlightAmount", "Highlight Amount", 0.1, 0, 1, 0.01),
      number("balance", "Balance", 0, -1, 1, 0.01),
    ],
  },
  {
    type: "lut",
    resource: "lut3d",
    name: "3D LUT",
    category: "Looks",
    description: "Sample a 3D color table using trilinear or tetrahedral interpolation.",
    execution: "fused-pixel",
    parameters: [
      percent("intensity", "Intensity", 100),
      choice("interpolation", "Interpolation", ["Trilinear", "Tetrahedral"]),
    ],
  },
];

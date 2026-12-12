import type { EffectDefinition } from "../../../api";
import { angle, choice, number, percent, toggle } from "../../parameter-builders";

export const STYLIZE_BASIC_EFFECTS: EffectDefinition[] = [
  {
    type: "glow",
    name: "Glow",
    category: "Stylize",
    description: "Thresholded HDR bloom with multi-resolution blur.",
    execution: "multi-pass",
    parameters: [
      number("threshold", "Glow Threshold", 0.65, 0, 4, 0.01),
      number("radius", "Glow Radius", 42, 0, 1000, 0.5, "px"),
      number("intensity", "Glow Intensity", 1.1, 0, 10, 0.05),
      choice("composite", "Composite", ["On Original", "Behind", "Glow Only"]),
    ],
  },
  {
    type: "bloom",
    name: "Filmic Bloom",
    category: "Stylize",
    description: "Looks-style soft highlight rolloff and bloom.",
    execution: "multi-pass",
    parameters: [
      number("threshold", "Threshold", 0.8, 0, 8, 0.01),
      number("radius", "Radius", 96, 0, 2000, 1, "px"),
      number("intensity", "Intensity", 0.8, 0, 10, 0.05),
      number("anamorphic", "Anamorphic", 0, -1, 1, 0.01),
    ],
  },
  {
    type: "find-edges",
    name: "Find Edges",
    category: "Stylize",
    description: "Sobel edge detection.",
    execution: "fused-pixel",
    parameters: [toggle("invert", "Invert", 0), percent("blend", "Blend With Original", 0)],
  },
  {
    type: "mosaic",
    name: "Mosaic",
    category: "Stylize",
    description: "Use the center color or average four quadrants of each block.",
    execution: "fused-pixel",
    parameters: [
      number("blocksX", "Horizontal Blocks", 64, 1, 2000, 1),
      number("blocksY", "Vertical Blocks", 36, 1, 2000, 1),
      toggle("sharp", "Sharp Colors"),
    ],
  },
  {
    type: "posterize",
    name: "Posterize",
    category: "Stylize",
    description: "Reduce color levels per channel.",
    execution: "fused-pixel",
    parameters: [number("levels", "Levels", 8, 2, 256, 1)],
  },
  {
    type: "emboss",
    name: "Emboss",
    category: "Stylize",
    description: "Directional relief lighting.",
    execution: "fused-pixel",
    parameters: [
      angle("direction", "Direction", 135),
      number("relief", "Relief", 2, 0, 20, 0.1),
      number("contrast", "Contrast", 1, 0, 10, 0.1),
      percent("blend", "Blend With Original", 0),
    ],
  },
];

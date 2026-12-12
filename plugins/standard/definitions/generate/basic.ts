import type { EffectDefinition } from "../../../api";
import { choice, color, number, percent } from "../../parameter-builders";

export const GENERATE_BASIC_EFFECTS: EffectDefinition[] = [
  {
    type: "fractal-noise",
    name: "Fractal Noise",
    category: "Generate",
    description: "Compute-generated multi-octave noise.",
    execution: "compute",
    parameters: [
      choice("fractalType", "Fractal Type", ["Basic", "Turbulent", "Dynamic"]),
      number("contrast", "Contrast", 1.2, 0, 5, 0.01),
      number("brightness", "Brightness", 0, -1, 1, 0.01),
      number("scale", "Scale", 180, 1, 4000, 1, "px"),
      number("complexity", "Complexity", 4, 1, 12, 0.1),
      number("evolution", "Evolution", 0, -1000, 1000, 0.1),
    ],
  },
  {
    type: "four-color-gradient",
    name: "4-Color Gradient",
    category: "Generate",
    description: "Four-point linear-light gradient generator.",
    execution: "fused-pixel",
    parameters: [
      color("color1", "Color 1", 0x172968),
      color("color2", "Color 2", 0x723dd8),
      color("color3", "Color 3", 0x189bc0),
      color("color4", "Color 4", 0x0b1029),
      number("blend", "Blend", 0.5, 0, 1, 0.01),
    ],
  },
  {
    type: "checkerboard",
    name: "Checkerboard",
    category: "Generate",
    description: "Resolution-independent checkerboard.",
    execution: "fused-pixel",
    parameters: [
      number("size", "Size", 80, 1, 2000, 1, "px"),
      color("color1", "Color 1", 0x141824),
      color("color2", "Color 2", 0x334267),
      percent("opacity", "Opacity", 100),
    ],
  },
  {
    type: "grid",
    name: "Grid",
    category: "Generate",
    description: "GPU analytic grid generator.",
    execution: "fused-pixel",
    parameters: [
      number("width", "Width", 120, 2, 4000, 1, "px"),
      number("height", "Height", 120, 2, 4000, 1, "px"),
      number("border", "Border", 2, 0, 100, 0.5, "px"),
      color("color", "Color", 0x6f86b7),
    ],
  },
];

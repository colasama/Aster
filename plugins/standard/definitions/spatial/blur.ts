import type { EffectDefinition } from "../../../api";
import { angle, choice, number, toggle } from "../../parameter-builders";

export const SPATIAL_BLUR_EFFECTS: EffectDefinition[] = [
  {
    type: "gaussian-blur",
    name: "Gaussian Blur",
    category: "Blur & Sharpen",
    description:
      "Approximate a Gaussian blur with a multiresolution kernel and optional edge extension.",
    execution: "multi-pass",
    parameters: [
      number("radius", "Blurriness", 18, 0, 500, 0.5, "px"),
      toggle("repeatEdge", "Repeat Edge Pixels"),
    ],
  },
  {
    type: "kawase-blur",
    name: "Fast Kawase Blur",
    category: "Blur & Sharpen",
    description: "Multi-resolution realtime blur for large radii.",
    execution: "multi-pass",
    parameters: [
      number("radius", "Radius", 24, 0, 1000, 1, "px"),
      number("iterations", "Iterations", 4, 1, 12),
    ],
  },
  {
    type: "directional-blur",
    name: "Directional Blur",
    category: "Blur & Sharpen",
    description: "Blur along a configurable direction.",
    execution: "multi-pass",
    parameters: [
      number("length", "Blur Length", 24, 0, 500, 0.5, "px"),
      angle("direction", "Direction", 0),
    ],
  },
  {
    type: "radial-blur",
    name: "Radial Blur",
    category: "Blur & Sharpen",
    description: "Spin or zoom blur around a point.",
    execution: "fused-pixel",
    parameters: [
      number("amount", "Amount", 12, -100, 100, 0.5),
      choice("mode", "Type", ["Spin", "Zoom"]),
    ],
  },
  {
    type: "bilateral-blur",
    name: "Bilateral Surface Blur",
    category: "Blur & Sharpen",
    description: "Edge-aware blur preserving important detail.",
    execution: "compute",
    parameters: [
      number("radius", "Radius", 12, 0, 100, 0.5, "px"),
      number("threshold", "Threshold", 0.12, 0, 1, 0.01),
    ],
  },
  {
    type: "sharpen",
    name: "Unsharp Mask",
    category: "Blur & Sharpen",
    description: "High-frequency contrast enhancement.",
    execution: "multi-pass",
    parameters: [
      number("amount", "Amount", 60, 0, 500, 1, "%"),
      number("radius", "Radius", 1.5, 0.1, 100, 0.1, "px"),
      number("threshold", "Threshold", 0, 0, 255),
    ],
  },
];

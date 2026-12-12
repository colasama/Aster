import type { EffectDefinition } from "../../../api";
import { angle, choice, number } from "../../parameter-builders";

export const SPATIAL_DISTORT_EFFECTS: EffectDefinition[] = [
  {
    type: "displacement-map",
    name: "Displacement Map",
    category: "Distort",
    description: "Displace pixels using a selected channel of the source texture.",
    execution: "fused-pixel",
    parameters: [
      number("horizontal", "Horizontal", 25, -1000, 1000, 0.5, "px"),
      number("vertical", "Vertical", 25, -1000, 1000, 0.5, "px"),
      choice("channel", "Map Channel", ["Luminance", "Red", "Green", "Blue", "Alpha"]),
    ],
  },
  {
    type: "turbulent-displace",
    name: "Turbulent Displace",
    category: "Distort",
    description: "Procedural noise displacement.",
    execution: "compute",
    parameters: [
      number("amount", "Amount", 50, 0, 500, 1, "px"),
      number("size", "Size", 100, 2, 2000, 1, "px"),
      number("complexity", "Complexity", 2, 1, 10, 0.1),
      number("evolution", "Evolution", 0, -100, 100, 0.1),
    ],
  },
  {
    type: "wave-warp",
    name: "Wave Warp",
    category: "Distort",
    description: "Analytic sine, square, triangle, and sawtooth deformation.",
    execution: "fused-pixel",
    parameters: [
      choice("waveType", "Wave Type", ["Sine", "Square", "Triangle", "Sawtooth"]),
      number("height", "Wave Height", 24, 0, 1000, 1, "px"),
      number("width", "Wave Width", 320, 1, 4000, 1, "px"),
      angle("direction", "Direction", 90),
      number("speed", "Wave Speed", 1, -10, 10, 0.1),
    ],
  },
  {
    type: "twirl",
    name: "Twirl",
    category: "Distort",
    description: "Twist pixels around a center point.",
    execution: "fused-pixel",
    parameters: [
      angle("angle", "Twirl Angle", 60),
      number("radius", "Twirl Radius", 280, 0, 4000, 1, "px"),
    ],
  },
  {
    type: "bulge",
    name: "Bulge",
    category: "Distort",
    description: "Lens-like radial bulge or pinch.",
    execution: "fused-pixel",
    parameters: [
      number("radius", "Radius", 300, 0, 4000, 1, "px"),
      number("height", "Bulge Height", 0.5, -1, 4, 0.01),
      number("taper", "Taper Radius", 1, 0, 1, 0.01),
    ],
  },
  {
    type: "chromatic",
    name: "Chromatic Aberration",
    category: "Distort",
    description: "Lens RGB channel separation.",
    execution: "fused-pixel",
    parameters: [
      number("amount", "Amount", 6, 0, 100, 0.1, "px"),
      angle("angle", "Direction", 0),
      number("falloff", "Edge Falloff", 1, 0, 4, 0.01),
    ],
  },
  {
    type: "transform",
    name: "Transform",
    category: "Distort",
    description: "Effect-space transform with motion blur.",
    execution: "fused-pixel",
    parameters: [
      number("positionX", "Position X", 0, -8000, 8000, 0.5, "px"),
      number("positionY", "Position Y", 0, -8000, 8000, 0.5, "px"),
      number("scale", "Scale", 100, 0, 1000, 0.1, "%"),
      angle("rotation", "Rotation", 0),
      number("shutter", "Shutter Angle", 0, 0, 720, 1, "°"),
    ],
  },
];

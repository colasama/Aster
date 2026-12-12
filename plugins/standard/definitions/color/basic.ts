import type { EffectDefinition } from "../../../api";
import { angle, choice, color, number, percent, toggle } from "../../parameter-builders";

export const COLOR_BASIC_EFFECTS: EffectDefinition[] = [
  {
    type: "brightness-contrast",
    name: "Brightness & Contrast",
    category: "Color Correction",
    description: "GPU-fused tonal adjustment.",
    execution: "fused-pixel",
    parameters: [
      number("brightness", "Brightness", 0, -1, 1, 0.01),
      number("contrast", "Contrast", 1, 0, 3, 0.01),
    ],
  },
  {
    type: "exposure",
    name: "Exposure",
    category: "Color Correction",
    description: "Linear-light exposure and gamma.",
    execution: "fused-pixel",
    parameters: [
      number("exposure", "Exposure", 0, -10, 10, 0.05, "EV"),
      number("offset", "Offset", 0, -1, 1, 0.001),
      number("gamma", "Gamma", 1, 0.1, 10, 0.01),
    ],
  },
  {
    type: "hue-saturation",
    name: "Hue / Saturation",
    category: "Color Correction",
    description: "Perceptual hue, saturation, and lightness.",
    execution: "fused-pixel",
    parameters: [
      angle("hue", "Master Hue", 0),
      number("saturation", "Saturation", 1, 0, 3, 0.01),
      number("lightness", "Lightness", 0, -1, 1, 0.01),
    ],
  },
  {
    type: "levels",
    name: "Levels",
    category: "Color Correction",
    description: "Input, gamma, and output range mapping.",
    execution: "fused-pixel",
    parameters: [
      number("inputBlack", "Input Black", 0, 0, 1, 0.001),
      number("inputWhite", "Input White", 1, 0, 1, 0.001),
      number("gamma", "Gamma", 1, 0.1, 10, 0.01),
      number("outputBlack", "Output Black", 0, 0, 1, 0.001),
      number("outputWhite", "Output White", 1, 0, 1, 0.001),
    ],
  },
  {
    type: "curves",
    name: "Curves",
    category: "Color Correction",
    description: "Editable RGB and channel tone curves.",
    execution: "fused-pixel",
    parameters: [
      number("shadows", "Shadows", 0, -1, 1, 0.01),
      number("midtones", "Midtones", 0, -1, 1, 0.01),
      number("highlights", "Highlights", 0, -1, 1, 0.01),
      ...["Red", "Green", "Blue"].flatMap((channel) =>
        ["Shadows", "Midtones", "Highlights"].map((point) =>
          number(`${channel.toLowerCase()}${point}`, `${channel} ${point}`, 0, -1, 1, 0.01),
        ),
      ),
    ],
  },
  {
    type: "vibrance",
    name: "Vibrance",
    category: "Color Correction",
    description: "Skin-safe adaptive saturation.",
    execution: "fused-pixel",
    parameters: [
      number("vibrance", "Vibrance", 0, -1, 1, 0.01),
      number("saturation", "Saturation", 1, 0, 3, 0.01),
    ],
  },
  {
    type: "tint",
    name: "Tint",
    category: "Color Correction",
    description: "Map luminance between two colors.",
    execution: "fused-pixel",
    parameters: [
      color("black", "Map Black To", 0x152446),
      color("white", "Map White To", 0xdce8ff),
      percent("amount", "Amount", 100),
    ],
  },
  {
    type: "color-balance",
    name: "Color Balance",
    category: "Color Correction",
    description: "Shadow, midtone, and highlight color balance.",
    execution: "fused-pixel",
    parameters: [
      number("shadows", "Shadow Balance", 0, -1, 1, 0.01),
      number("midtones", "Midtone Balance", 0, -1, 1, 0.01),
      number("highlights", "Highlight Balance", 0, -1, 1, 0.01),
      toggle("preserveLuminosity", "Preserve Luminosity"),
    ],
  },
  {
    type: "color-matrix",
    name: "Color Matrix",
    category: "Channel",
    description: "Apply a three-row RGB matrix with offsets, contrast, saturation, and gain.",
    execution: "fused-pixel",
    parameters: [
      number("contrast", "Contrast", 1, 0, 3, 0.01),
      number("saturation", "Saturation", 1, 0, 3, 0.01),
      number("gain", "Gain", 1, 0, 8, 0.01),
      ...["Red", "Green", "Blue"].flatMap((out, row) => [
        ...["Red", "Green", "Blue"].map((input, column) =>
          number(`matrix${row}${column}`, `${input} → ${out}`, row === column ? 1 : 0, -4, 4, 0.01),
        ),
        number(`offset${row}`, `${out} Offset`, 0, -2, 2, 0.01),
      ]),
    ],
  },
  {
    type: "channel-mixer",
    name: "Channel Mixer",
    category: "Channel",
    description: "Mix RGB channels in linear light.",
    execution: "fused-pixel",
    parameters: [
      number("red", "Red Gain", 1, -2, 2, 0.01),
      number("green", "Green Gain", 1, -2, 2, 0.01),
      number("blue", "Blue Gain", 1, -2, 2, 0.01),
      number("greenToRed", "Green → Red", 0, -2, 2, 0.01),
      number("blueToRed", "Blue → Red", 0, -2, 2, 0.01),
      number("redToGreen", "Red → Green", 0, -2, 2, 0.01),
      number("blueToGreen", "Blue → Green", 0, -2, 2, 0.01),
      number("redToBlue", "Red → Blue", 0, -2, 2, 0.01),
      number("greenToBlue", "Green → Blue", 0, -2, 2, 0.01),
      toggle("monochrome", "Monochrome", 0),
    ],
  },
  {
    type: "minimax",
    name: "Minimax",
    category: "Channel",
    description: "GPU morphological grow/shrink operation.",
    execution: "compute",
    parameters: [
      number("radius", "Radius", 2, 0, 127, 1, "px"),
      choice("operation", "Operation", ["Maximum", "Minimum"]),
      choice("channel", "Channel", ["Color", "Alpha"]),
    ],
  },
];

import type { EffectDefinition } from "../../../api";
import { choice, number } from "../../parameter-builders";

export const COMPOSITING_TIME_EFFECTS: EffectDefinition[] = [
  {
    type: "echo",
    name: "Echo",
    category: "Time",
    description:
      "Composite echoes along the sampled layer translation path using the current image.",
    execution: "temporal",
    parameters: [
      number("echoTime", "Echo Time", -0.033, -10, 10, 0.001, "s"),
      number("echoes", "Number of Echoes", 8, 1, 128, 1),
      number("decay", "Decay", 0.8, 0, 2, 0.01),
      choice("operator", "Echo Operator", ["Add", "Maximum", "Screen", "Composite"]),
    ],
  },
  {
    type: "posterize-time",
    name: "Posterize Time",
    category: "Time",
    description: "Quantize arbitrary-time evaluation to a target frame rate.",
    execution: "temporal",
    parameters: [number("frameRate", "Frame Rate", 12, 1, 240, 0.001, "fps")],
  },
  {
    type: "motion-trails",
    name: "Motion Trails",
    category: "Time",
    description: "Accumulate a weighted trail along the sampled layer translation path.",
    execution: "temporal",
    parameters: [
      number("samples", "Samples", 12, 2, 64, 1),
      number("duration", "Duration", 0.35, 0, 5, 0.01, "s"),
      number("decay", "Decay", 0.82, 0, 1, 0.01),
    ],
  },
];

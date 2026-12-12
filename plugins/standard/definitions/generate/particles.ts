import type { EffectDefinition } from "../../../api";
import { number } from "../../parameter-builders";

export const GENERATE_PARTICLES_EFFECTS: EffectDefinition[] = [
  {
    type: "particle-world",
    name: "GPU Particle World",
    category: "Simulation",
    description: "Compute-simulated deterministic particle system.",
    execution: "compute",
    parameters: [
      number("birthRate", "Birth Rate", 2, 0, 100, 0.1),
      number("longevity", "Longevity", 3, 0.01, 120, 0.01, "s"),
      number("velocity", "Velocity", 1, 0, 100, 0.01),
      number("gravity", "Gravity", 0.5, -10, 10, 0.01),
      number("seed", "Random Seed", 1, 0, 65535, 1),
    ],
  },
];

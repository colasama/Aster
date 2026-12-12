import type { EffectPack } from "../api";
import { definitions } from "./catalog";
import { LOOK_PRESETS } from "./presets";

const demo: EffectPack["demo"] = {
  orb: [{ type: "glow", name: "Glow", parameters: { radius: 96, intensity: 1.8 } }],
  ribbon: [{ type: "chromatic", name: "Chromatic Aberration", parameters: { amount: 8 } }],
  title: [
    { type: "exposure", name: "Exposure", parameters: { exposure: 0.35 } },
    { type: "glow", name: "Selective Glow", parameters: { radius: 42, intensity: 0.7 } },
  ],
};

export const standardEffects = {
  definitions,
  presets: LOOK_PRESETS,
  menu: {
    glow: "glow",
    blur: "kawase-blur",
    colorMatrix: "color-matrix",
    looks: "looks-color-lab",
  },
  styles: { "outer-glow": {}, "drop-shadow": {}, "color-overlay": { opacity: 100 } },
  actions: {
    depthOfField: {
      type: "camera-lens-blur",
      name: "AI Background Depth of Field",
      parameters: { radius: 28, highlightGain: 1.4 },
    },
    glow: { type: "glow", name: "AI Glow", parameters: { radius: 64, intensity: 1.35 } },
  },
  demo,
  benchmark: ["gaussian-blur", "glow", "curves", "chromatic", "exposure"],
} satisfies EffectPack;

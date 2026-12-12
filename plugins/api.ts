export type EffectExecution = "fused-pixel" | "multi-pass" | "compute" | "temporal";
export type ParameterKind =
  | "number"
  | "angle"
  | "percent"
  | "color"
  | "choice"
  | "toggle"
  | "texture";

export interface EffectParameterDefinition {
  key: string;
  label: string;
  kind: ParameterKind;
  defaultValue: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
}

export interface EffectDefinition {
  type: string;
  name: string;
  category: string;
  description: string;
  execution: EffectExecution;
  resource?: "lut3d";
  parameters: EffectParameterDefinition[];
}

export interface EffectPresetEntry {
  type: string;
  parameters?: Record<string, number>;
}

export interface EffectPreset {
  id: string;
  name: string;
  description: string;
  palette: [string, string, string];
  effects: EffectPresetEntry[];
}

export type EffectAction = Required<EffectPresetEntry> & { name: string };

export interface EffectPack {
  definitions: readonly EffectDefinition[];
  presets: readonly EffectPreset[];
  menu: Readonly<Record<string, string>>;
  styles: Readonly<Record<string, Record<string, number>>>;
  actions: Readonly<Record<"depthOfField" | "glow", EffectAction>>;
  demo: Readonly<Record<"orb" | "ribbon" | "title", readonly EffectAction[]>>;
  benchmark: readonly string[];
}

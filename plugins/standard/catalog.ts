import type { EffectDefinition } from "../api";
import { ADDITIONAL_EFFECTS } from "./definitions/color/additional";
import { COLOR_BASIC_EFFECTS } from "./definitions/color/basic";
import { COLOR_EFFECTS } from "./definitions/color/color";
import { COLOR_PIPELINE_EFFECTS } from "./definitions/color/color-pipeline";
import { PROFESSIONAL_COLOR_EFFECTS } from "./definitions/color/color-professional";
import { COLOR_FILTERS_EFFECTS } from "./definitions/color/filters";
import { COLOR_LOOKS_EFFECTS } from "./definitions/color/looks";
import { CHANNEL_KEYING_EFFECTS } from "./definitions/compositing/channel-keying";
import { CHANNEL_UTILITY_EFFECTS } from "./definitions/compositing/channel-utility";
import { KEYING_CLEANUP_EFFECTS } from "./definitions/compositing/keying-cleanup";
import { COMPOSITING_KEYS_EFFECTS } from "./definitions/compositing/keys";
import { LAYER_STYLE_EFFECTS } from "./definitions/compositing/layer-styles";
import { MATTE_REFINE_EFFECTS } from "./definitions/compositing/matte-refine";
import { STYLIZE_TRANSITION_EFFECTS } from "./definitions/compositing/stylize-transitions";
import { COMPOSITING_TIME_EFFECTS } from "./definitions/compositing/time";
import { ADVANCED_TRANSITIONS } from "./definitions/compositing/transitions-advanced";
import { COMPOSITING_WIPES_EFFECTS } from "./definitions/compositing/wipes";
import { GENERATE_BASIC_EFFECTS } from "./definitions/generate/basic";
import { DRAW_GENERATOR_EFFECTS } from "./definitions/generate/draw-generators";
import { ENVIRONMENT_EFFECTS } from "./definitions/generate/environment";
import { GENERATOR_EFFECTS } from "./definitions/generate/generators";
import { LIGHTING_EFFECTS } from "./definitions/generate/lighting";
import { GENERATE_PARTICLES_EFFECTS } from "./definitions/generate/particles";
import { SIMULATION_EFFECTS } from "./definitions/generate/simulation";
import { SPATIAL_BLUR_EFFECTS } from "./definitions/spatial/blur";
import { BLUR_SHARPEN_EFFECTS } from "./definitions/spatial/blur-sharpen";
import { DETAIL_PROCESSING_EFFECTS } from "./definitions/spatial/detail-processing";
import { SPATIAL_DISTORT_EFFECTS } from "./definitions/spatial/distort";
import { ADVANCED_DISTORT_EFFECTS } from "./definitions/spatial/distort-advanced";
import { FRAMING_EFFECTS } from "./definitions/spatial/framing";
import { IMMERSIVE_VIDEO_EFFECTS } from "./definitions/spatial/immersive-video";
import { PERSPECTIVE_EFFECTS } from "./definitions/spatial/perspective";
import { STYLIZE_BASIC_EFFECTS } from "./definitions/stylize/basic";
import { NOISE_GRAIN_EFFECTS } from "./definitions/stylize/noise-grain";
import { STYLIZE_OPTICAL_EFFECTS } from "./definitions/stylize/optical";
import { QC_OVERLAY_EFFECTS } from "./definitions/stylize/qc-overlays";
import { RETRO_MEDIA_EFFECTS } from "./definitions/stylize/retro-media";
import { ADVANCED_STYLIZE_EFFECTS } from "./definitions/stylize/stylize-advanced";

export const definitions: EffectDefinition[] = [
  ...SPATIAL_BLUR_EFFECTS,
  ...COLOR_BASIC_EFFECTS,
  ...SPATIAL_DISTORT_EFFECTS,
  ...GENERATE_BASIC_EFFECTS,
  ...STYLIZE_BASIC_EFFECTS,
  ...COMPOSITING_KEYS_EFFECTS,
  ...COMPOSITING_TIME_EFFECTS,
  ...COMPOSITING_WIPES_EFFECTS,
  ...GENERATE_PARTICLES_EFFECTS,
  ...COLOR_LOOKS_EFFECTS,
  ...COLOR_FILTERS_EFFECTS,
  ...STYLIZE_OPTICAL_EFFECTS,
  ...ADDITIONAL_EFFECTS,
  ...GENERATOR_EFFECTS,
  ...IMMERSIVE_VIDEO_EFFECTS,
  ...ENVIRONMENT_EFFECTS,
  ...FRAMING_EFFECTS,
  ...STYLIZE_TRANSITION_EFFECTS,
  ...COLOR_EFFECTS,
  ...COLOR_PIPELINE_EFFECTS,
  ...CHANNEL_KEYING_EFFECTS,
  ...KEYING_CLEANUP_EFFECTS,
  ...CHANNEL_UTILITY_EFFECTS,
  ...BLUR_SHARPEN_EFFECTS,
  ...PERSPECTIVE_EFFECTS,
  ...LAYER_STYLE_EFFECTS,
  ...NOISE_GRAIN_EFFECTS,
  ...ADVANCED_TRANSITIONS,
  ...SIMULATION_EFFECTS,
  ...ADVANCED_STYLIZE_EFFECTS,
  ...MATTE_REFINE_EFFECTS,
  ...LIGHTING_EFFECTS,
  ...PROFESSIONAL_COLOR_EFFECTS,
  ...QC_OVERLAY_EFFECTS,
  ...RETRO_MEDIA_EFFECTS,
  ...ADVANCED_DISTORT_EFFECTS,
  ...DRAW_GENERATOR_EFFECTS,
  ...DETAIL_PROCESSING_EFFECTS,
];

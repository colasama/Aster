export const BUFFER_VISUALIZATIONS = [
  "beauty",
  "linearColor",
  "luminance",
  "alpha",
  "depthFog",
  "depthOfField",
  "selectionIsolation",
  "vectorMotionBlur",
  "normal",
  "objectId",
  "materialId",
  "worldPosition",
  "motionVector",
] as const;

export type BufferVisualization = (typeof BUFFER_VISUALIZATIONS)[number];

import { EFFECT_BY_TYPE } from "../../effects/registry";
import { assertAdjustmentLayerInvariants } from "../layers/adjustment-layer";
import type { Composition, Layer, Project } from "../types";

export const NESTED_ADJUSTMENT_ERROR =
  "Adjustment layers in precomposition sources require a texture surface wrapper (3D or with enabled effects)";
export const ENABLED_LUT_LIMIT_ERROR = "A layer can contain at most one enabled 3D LUT effect";

/** Keep ordinary 2D groups flattened; effects need the group's combined alpha. */
export function needsPrecompositionSurface(layer: Layer): boolean {
  return layer.threeDimensional || layer.effects.some((effect) => effect.enabled);
}

/**
 * Flattening a precomposition drops camera layers, so a source containing one
 * must rasterize through its own camera on a precomposition surface instead.
 * Deeper precompositions decide for themselves when their own flatten pass runs.
 */
export function containsCameraLayer(composition: Pick<Composition, "layers">): boolean {
  return composition.layers.some((layer) => layer.kind === "camera");
}

export function assertLayerEffectLimits(layer: Pick<Layer, "effects">, path = "layer"): void {
  const enabledLutCount = layer.effects.filter(
    (effect) => effect.enabled && EFFECT_BY_TYPE.get(effect.type)?.resource === "lut3d",
  ).length;
  if (enabledLutCount > 1) throw new Error(`${path}: ${ENABLED_LUT_LIMIT_ERROR}`);
}

export function assertCompositionRenderBoundaries(
  composition: Pick<Composition, "layers" | "width" | "height">,
  path = "composition",
): void {
  for (const [index, layer] of composition.layers.entries()) {
    assertAdjustmentLayerInvariants(layer, composition, `${path}.layers[${index}]`);
    assertLayerEffectLimits(layer, `${path}.layers[${index}]`);
  }
}

export function assertProjectRenderBoundaries(
  project: Pick<Project, "compositions">,
  path = "project",
): void {
  const compositions = new Map(
    project.compositions.map((composition) => [composition.id, composition] as const),
  );
  for (const [index, composition] of project.compositions.entries()) {
    assertCompositionRenderBoundaries(composition, `${path}.compositions[${index}]`);
    for (const layer of composition.layers) {
      if (layer.kind !== "precomposition" || !layer.sourceCompositionId) continue;
      const source = compositions.get(layer.sourceCompositionId);
      if (
        source &&
        !needsPrecompositionSurface(layer) &&
        !containsCameraLayer(source) &&
        flatRenderTreeContainsAdjustment(source, compositions, new Set())
      )
        throw new Error(NESTED_ADJUSTMENT_ERROR);
    }
  }
}

function flatRenderTreeContainsAdjustment(
  composition: Composition,
  compositions: ReadonlyMap<string, Composition>,
  visiting: Set<string>,
): boolean {
  if (composition.layers.some((layer) => layer.kind === "adjustment")) return true;
  if (visiting.has(composition.id)) return false;
  const nextVisiting = new Set(visiting).add(composition.id);
  return composition.layers.some((layer) => {
    if (layer.kind !== "precomposition" || !layer.sourceCompositionId) return false;
    const source = compositions.get(layer.sourceCompositionId);
    if (!source || needsPrecompositionSurface(layer) || containsCameraLayer(source)) return false;
    return flatRenderTreeContainsAdjustment(source, compositions, nextVisiting);
  });
}

export function assertCanAddLayer(
  project: Pick<Project, "compositions">,
  composition: Composition,
  layer: Layer,
): void {
  assertProjectWithLayers(project, composition, [layer, ...composition.layers]);
}

export function assertCanUpdateLayer(
  project: Pick<Project, "compositions">,
  composition: Composition,
  layer: Layer,
): void {
  assertProjectWithLayers(
    project,
    composition,
    composition.layers.map((candidate) => (candidate.id === layer.id ? layer : candidate)),
  );
}

function assertProjectWithLayers(
  project: Pick<Project, "compositions">,
  composition: Composition,
  layers: Layer[],
): void {
  const updatedComposition = { ...composition, layers };
  assertProjectRenderBoundaries({
    compositions: project.compositions.map((candidate) =>
      candidate.id === composition.id ? updatedComposition : candidate,
    ),
  });
}

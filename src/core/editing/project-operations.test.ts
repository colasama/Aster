import { describe, expect, it } from "vitest";
import { createLayerForComposition } from "../layers/layer-factory";
import { createDemoProject } from "../project/demo-project";
import { planPrecomposition } from "../project/precomposition";
import { activeComposition, createBlankProject } from "../project/project";
import { applyOperations } from "./operations";

describe("project operations", () => {
  it("manages shared footage sources without cloning embedded bytes on unrelated edits", () => {
    const project = createBlankProject();
    const composition = activeComposition(project);
    const bytes = `data:image/png;base64,${"A".repeat(1024)}`;
    const source = {
      id: crypto.randomUUID(),
      kind: "still" as const,
      name: "plate.png",
      mimeType: "image/png",
      contentIdentity: "test:shared-plate",
      dataUrl: bytes,
      width: 1920,
      height: 1080,
      interpretation: { alpha: "straight" as const, colorSpace: "srgb" as const },
    };
    const first = createLayerForComposition("image", composition);
    const second = createLayerForComposition("image", composition);
    first.sourceId = source.id;
    second.sourceId = source.id;
    const imported = applyOperations(project, [
      { type: "addSource", source },
      { type: "addLayer", layer: first },
      { type: "addLayer", layer: second },
    ]);
    expect(imported.sources[0].dataUrl).toBe(bytes);
    expect(imported.compositions[0].layers.slice(0, 2).map((layer) => layer.sourceId)).toEqual([
      source.id,
      source.id,
    ]);

    const renamed = applyOperations(imported, [
      { type: "renameLayer", layerId: first.id, name: "Plate instance" },
    ]);
    expect(renamed.sources[0]).toBe(imported.sources[0]);
    expect(() =>
      applyOperations(imported, [{ type: "removeSource", sourceId: source.id }]),
    ).toThrow("still reference it");

    const detached = applyOperations(imported, [
      { type: "setLayerSource", layerId: first.id },
      { type: "setLayerSource", layerId: second.id },
      { type: "cleanupOrphanSources" },
    ]);
    expect(detached.sources).toEqual([]);
  });

  it("relinks, reloads, and interprets one stable footage source", () => {
    const project = createBlankProject();
    const source = {
      id: crypto.randomUUID(),
      kind: "video" as const,
      name: "take.mp4",
      mimeType: "video/mp4",
      contentIdentity: "test:take-1",
      relativePath: "assets/take.mp4",
      width: 1280,
      height: 720,
      duration: 5,
      interpretation: { alpha: "straight" as const, colorSpace: "srgb" as const },
    };
    const added = applyOperations(project, [{ type: "addSource", source }]);
    const relinked = applyOperations(added, [
      {
        type: "relinkSource",
        sourceId: source.id,
        name: "take-new.mp4",
        contentIdentity: "test:take-2",
        runtimeUrl: "asset://take-new.mp4",
      },
      {
        type: "interpretSource",
        sourceId: source.id,
        interpretation: {
          alpha: "ignore",
          colorSpace: "display-p3",
          frameRate: { numerator: 24_000, denominator: 1001 },
        },
      },
    ]);
    expect(relinked.sources[0]).toMatchObject({
      name: "take-new.mp4",
      contentIdentity: "test:take-2",
      relativePath: undefined,
      runtimeUrl: "asset://take-new.mp4",
      interpretation: {
        alpha: "ignore",
        colorSpace: "display-p3",
        frameRate: { numerator: 24_000, denominator: 1001 },
      },
    });
    const current = relinked.sources[0];
    if (current.kind !== "video") throw new Error("Expected video source");
    const reloaded = applyOperations(relinked, [
      {
        type: "reloadSource",
        sourceId: source.id,
        source: { ...current, width: 1920, height: 1080, duration: 6 },
      },
    ]);
    expect(reloaded.sources[0]).toMatchObject({ width: 1920, height: 1080, duration: 6 });
  });

  it("deletes only empty folders and unreferenced non-final compositions", () => {
    const source = createDemoProject();
    const removableComposition = structuredClone(source.compositions[0]);
    if (!removableComposition) return;
    removableComposition.id = crypto.randomUUID();
    removableComposition.name = "Removable";
    removableComposition.layers = [];
    const folder = { id: crypto.randomUUID(), name: "Empty" };
    const removable = applyOperations(source, [
      { type: "addComposition", composition: removableComposition, activate: false },
      { type: "addProjectFolder", folder },
      { type: "removeProjectFolder", folderId: folder.id },
      { type: "removeComposition", compositionId: removableComposition.id },
    ]);
    expect(removable.folders).toHaveLength(0);
    expect(removable.compositions).toHaveLength(1);
    expect(() =>
      applyOperations(removable, [
        { type: "removeComposition", compositionId: removable.compositions[0]?.id ?? "missing" },
      ]),
    ).toThrow(/keep one composition/);
  });

  it("precomposes with stable IDs through a deterministic operation", () => {
    const source = createDemoProject();
    const layerId = activeComposition(source).layers[0].id;
    const plan = planPrecomposition(source, [layerId]);
    expect(plan).toBeDefined();
    if (!plan) return;
    const operation = { type: "precomposeLayers" as const, ...plan };
    const first = applyOperations(source, [operation]);
    const replay = applyOperations(source, [structuredClone(operation)]);
    expect({ ...first, updatedAt: "" }).toEqual({ ...replay, updatedAt: "" });
    expect(activeComposition(first).layers[plan.insertionIndex].id).toBe(plan.wrapper.id);
    expect(first.compositions.some((entry) => entry.id === plan.nestedComposition.id)).toBe(true);
  });
});

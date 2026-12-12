import { useMemo, useState } from "react";
import type { RenderSnapshotIdentity } from "../../core/rendering/render-snapshot";
import type { Composition } from "../../core/types";
import type { NativeViewOptions } from "../../renderer/native-project/preview-view";
import type { ViewportScene } from "./viewport-geometry";

interface SelectionFrame extends ViewportScene {
  snapshot: RenderSnapshotIdentity;
  composition: Composition;
  time: number;
}

/** Boxes are shared by all selections at a given time. During interactive
 * changes the viewer can draw optimistic controls until the new frame arrives. */
export function useViewportScene(
  composition: Composition,
  snapshot: RenderSnapshotIdentity,
  time: number,
  selection: readonly string[],
  enabled: boolean,
  pickBoxes: boolean,
) {
  const [sample, setSample] = useState<SelectionFrame>();
  const observe = useMemo<NativeViewOptions["observe"]>(() => {
    if (!enabled || (!pickBoxes && !selection.length)) return;
    const ids = new Set(selection.slice(0, 64));
    if (ids.size && ids.size < 64) {
      for (const layer of composition.layers) {
        if (layer.parentId && ids.has(layer.id)) ids.add(layer.parentId);
        if (ids.size === 64) break;
      }
    }
    return {
      ids: [...ids],
      pickBoxes,
      receive(result) {
        setSample({
          composition,
          snapshot,
          time,
          visible: new Set(result.visibleLayerIds),
          geometry: new Map(result.geometry.map((g) => [g.id, g])),
          pickBoxes: result.pickBoxes,
        });
      },
    };
  }, [composition, snapshot, time, selection, enabled, pickBoxes]);
  const scene =
    enabled &&
    sample?.snapshot === snapshot &&
    sample.composition === composition &&
    sample.time === time
      ? sample
      : undefined;
  return { observe, scene };
}

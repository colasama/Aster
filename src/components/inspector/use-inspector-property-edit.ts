import { useCallback, useEffect, useRef } from "react";
import type { Operation } from "../../core/editing/operations";
import type { Project } from "../../core/types";
import { useEditor } from "../../state/editor-store";
import type { NumericEditPhase } from "../NumericInput";

type PropertyEdit = Extract<
  Operation,
  { type: "setProperty" | "addKeyframe" | "setEffectParameterAtTime" }
>;

export function useInspectorPropertyEdit() {
  const { state, dispatch } = useEditor();
  const transaction = useRef<{ base: Project; operations: PropertyEdit[] } | undefined>(undefined);
  const cancel = useCallback(() => {
    const current = transaction.current;
    transaction.current = undefined;
    if (current) dispatch({ type: "cancelPreview", base: current.base });
  }, [dispatch]);
  useEffect(() => cancel, [cancel]);

  return (input: Operation | readonly Operation[], phase: NumericEditPhase = "commit") => {
    if (phase === "cancel") return cancel();
    const operations = (Array.isArray(input) ? input : [input])
      .filter(
        (operation): operation is PropertyEdit =>
          operation.type === "setProperty" ||
          operation.type === "addKeyframe" ||
          operation.type === "setEffectParameterAtTime",
      )
      .map((operation): PropertyEdit => {
        const first = transaction.current?.operations.find(
          (entry) =>
            entry.layerId === operation.layerId &&
            (entry.type === "setEffectParameterAtTime" &&
            operation.type === "setEffectParameterAtTime"
              ? entry.effectId === operation.effectId && entry.parameter === operation.parameter
              : "path" in entry && "path" in operation && entry.path === operation.path),
        );
        if (first?.type === "addKeyframe" && operation.type === "addKeyframe")
          return { ...operation, keyframe: { ...operation.keyframe, id: first.keyframe.id } };
        if (
          first?.type === "setEffectParameterAtTime" &&
          operation.type === "setEffectParameterAtTime"
        )
          return { ...operation, keyframeId: first.keyframeId };
        return operation;
      });
    if (!operations.length) return cancel();
    if (phase === "preview") {
      transaction.current ??= { base: state.project, operations };
      dispatch({ type: "previewOperation", base: transaction.current.base, operations });
    } else {
      const base = transaction.current?.base;
      transaction.current = undefined;
      dispatch({ type: "operation", operations, historyBase: base });
    }
  };
}

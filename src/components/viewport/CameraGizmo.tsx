import { type Dispatch, useEffect, useRef } from "react";
import { propertyValueOperationAtTime } from "../../core/editing/property-edit-operation";
import { lensFromZoom } from "../../core/scene/camera-optics";
import { evaluateCameraProperty } from "../../core/scene/camera-properties";
import { createId, type EvaluatedTransform, type Layer, type Project } from "../../core/types";
import { useI18n } from "../../i18n/react";
import type { EditorAction } from "../../state/editor-store";
import { bindWindowPointerDrag } from "../use-window-pointer-drag";

interface CameraGizmoProps {
  activeTool: "select" | "rotate";
  dispatch: Dispatch<EditorAction>;
  layer: Layer;
  project: Project;
  transform: EvaluatedTransform;
  time: number;
  zoom: number;
}

export function CameraGizmo({
  activeTool,
  dispatch,
  layer,
  project,
  transform,
  time,
  zoom,
}: CameraGizmoProps) {
  const { t } = useI18n();
  const drag = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => drag.current?.(), []);
  if (!layer.camera) return null;
  const composition =
    project.compositions.find((candidate) => candidate.id === project.activeCompositionId) ??
    project.compositions[0];
  const angleOfView = lensFromZoom(
    evaluateCameraProperty(layer.camera, "zoom", time),
    evaluateCameraProperty(layer.camera, "filmSize", time),
    composition?.width ?? 1920,
  ).angleOfViewDegrees;
  const geometry = cameraGizmoGeometry(layer.camera.projection, angleOfView);
  const moveBy = (
    x: number,
    y: number,
    historyBase?: Project,
    insertedKeyframeIds?: { positionX: string; positionY: string },
  ) =>
    dispatch({
      type: "operation",
      historyBase,
      operations: [
        propertyValueOperationAtTime(layer, "position.0", x, time, insertedKeyframeIds?.positionX),
        propertyValueOperationAtTime(layer, "position.1", y, time, insertedKeyframeIds?.positionY),
      ],
    });

  return (
    <button
      aria-label={t("viewport.camera.gizmo", { name: layer.name })}
      className={`camera-gizmo ${layer.locked ? "locked" : ""}`}
      onKeyDown={(event) => {
        if (layer.locked || !event.key.startsWith("Arrow")) return;
        event.preventDefault();
        const amount = event.shiftKey ? 10 : 1;
        moveBy(
          transform.position[0] +
            (event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0),
          transform.position[1] +
            (event.key === "ArrowUp" ? -amount : event.key === "ArrowDown" ? amount : 0),
        );
      }}
      onPointerDown={(event) => {
        if (layer.locked || event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        const element = event.currentTarget;
        const startX = event.clientX;
        const startY = event.clientY;
        const pointerId = event.pointerId;
        const initialX = transform.position[0];
        const initialY = transform.position[1];
        const initialRotation = transform.rotation[2];
        const bounds = element.getBoundingClientRect();
        const centerX = bounds.left + 18;
        const centerY = bounds.top + 40;
        const startAngle = Math.atan2(event.clientY - centerY, event.clientX - centerX);
        let nextX = initialX;
        let nextY = initialY;
        let nextRotation = initialRotation;
        const insertedKeyframeIds = {
          positionX: createId(),
          positionY: createId(),
          rotationZ: createId(),
        };
        const cancel = () => {
          drag.current = undefined;
          dispatch({ type: "cancelPreview", base: project });
        };
        const rotation = () =>
          propertyValueOperationAtTime(
            layer,
            "rotation.2",
            nextRotation,
            time,
            insertedKeyframeIds.rotationZ,
          );
        drag.current = bindWindowPointerDrag(window, pointerId, {
          onCancel: cancel,
          onMove: (moveEvent) => {
            if (activeTool === "rotate") {
              const angle = Math.atan2(moveEvent.clientY - centerY, moveEvent.clientX - centerX);
              nextRotation = initialRotation + ((angle - startAngle) * 180) / Math.PI;
              dispatch({ type: "previewOperation", base: project, operations: [rotation()] });
            } else {
              nextX = initialX + (moveEvent.clientX - startX) / zoom;
              nextY = initialY + (moveEvent.clientY - startY) / zoom;
              dispatch({
                type: "previewOperation",
                base: project,
                operations: [
                  propertyValueOperationAtTime(
                    layer,
                    "position.0",
                    nextX,
                    time,
                    insertedKeyframeIds.positionX,
                  ),
                  propertyValueOperationAtTime(
                    layer,
                    "position.1",
                    nextY,
                    time,
                    insertedKeyframeIds.positionY,
                  ),
                ],
              });
            }
          },
          onCommit: () => {
            drag.current = undefined;
            if (activeTool === "rotate") {
              if (Math.abs(nextRotation - initialRotation) < 0.01) return cancel();
              dispatch({ type: "operation", historyBase: project, operations: [rotation()] });
            } else if (Math.hypot(nextX - initialX, nextY - initialY) >= 0.01)
              moveBy(nextX, nextY, project, insertedKeyframeIds);
            else cancel();
          },
        });
      }}
      style={{
        left: `${transform.position[0] * zoom}px`,
        top: `${transform.position[1] * zoom}px`,
        transform: `translate(-18px, -40px) rotate(${transform.rotation[2]}deg)`,
      }}
      title={
        layer.camera.projection === "perspective"
          ? t("viewport.camera.perspectiveHint", { degrees: Math.round(angleOfView) })
          : t("viewport.camera.orthographicHint", {
              pixels: Math.round(evaluateCameraProperty(layer.camera, "orthographicSize", time)),
            })
      }
      type="button"
    >
      <svg aria-hidden="true" viewBox="0 0 128 80">
        <path className="camera-frustum" d={geometry.path} />
        <path className="camera-body" d="M5 25h27v30H5zM32 32l15-9v34l-15-9z" />
        <circle className="camera-center" cx="18" cy="40" r="3" />
      </svg>
      <small>
        {layer.camera.projection === "orthographic" ? t("viewport.camera.ortho") : geometry.label}
      </small>
    </button>
  );
}

export function cameraGizmoGeometry(
  projection: "perspective" | "orthographic",
  angleOfView: number,
): { path: string; label: string } {
  if (projection === "orthographic") return { path: "M47 24H118M47 56H118M118 24V56", label: "" };
  const safeFov = Math.max(1, Math.min(179, angleOfView));
  const spread = Math.max(9, Math.min(35, Math.tan((safeFov * Math.PI) / 360) * 28));
  return {
    path: `M47 32L118 ${40 - spread}M47 48L118 ${40 + spread}M118 ${40 - spread}V${40 + spread}`,
    label: `${Math.round(safeFov)}°`,
  };
}

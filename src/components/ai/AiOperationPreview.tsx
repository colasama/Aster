import { Check, ListChecks, ShieldCheck, ShieldQuestion, X } from "lucide-react";
import type { VisualVerification } from "../../ai/agent-protocol";
import type { Operation } from "../../core/editing/operations";
import type { Composition } from "../../core/types";
import type { Translate } from "../../i18n/core";
import { useI18n } from "../../i18n/react";

export interface OperationPreview {
  summary: string;
  operations: Operation[];
  included: boolean[];
  baseRevision: number;
  verification: VisualVerification;
}

export function AiOperationPreview({
  preview,
  composition,
  showSummary,
  onToggle,
  onReject,
  onAccept,
}: {
  preview: OperationPreview;
  composition: Composition;
  showSummary: boolean;
  onToggle: (index: number) => void;
  onReject: () => void;
  onAccept: (operations: Operation[]) => void;
}) {
  const { t } = useI18n();
  const { included, operations, verification } = preview;
  const count = included.filter(Boolean).length;
  const verified = verification === "verified_by_primary_model";
  return (
    <section className="operation-preview" aria-label={t("ai.preview")}>
      <div className="preview-heading">
        <ListChecks size={15} />
        <strong>{t("ai.preview")}</strong>
        <span>
          {count} / {operations.length}
        </span>
      </div>
      {showSummary && <p>{preview.summary}</p>}
      <div className="ai-verification" data-verified={verified}>
        {verified ? <ShieldCheck size={13} /> : <ShieldQuestion size={13} />}
        {verificationText(t, verification)}
      </div>
      <div className="operation-list">
        {operations.map((operation, index) => (
          <label key={JSON.stringify(operation)}>
            <input
              aria-label={t("ai.includeOperation", { number: index + 1 })}
              checked={included[index]}
              onChange={() => onToggle(index)}
              type="checkbox"
            />
            <span className="operation-diff">
              <code>{operation.type}</code>
              <span>{describeOperation(operation, composition, t)}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="preview-actions">
        <button
          className="control-button reject"
          aria-label={t("ai.reject")}
          title={t("ai.reject")}
          onClick={onReject}
          type="button"
        >
          <X size={14} />
        </button>
        <button
          className={
            count && count < operations.length ? "control-button primary" : "control-button"
          }
          disabled={!count}
          onClick={() => onAccept(operations.filter((_, index) => included[index]))}
          type="button"
        >
          {t("ai.acceptSelected")}
        </button>
        <button
          className={
            count === operations.length ? "control-button accept primary" : "control-button accept"
          }
          onClick={() => onAccept(operations)}
          type="button"
        >
          <Check size={13} /> {t("ai.acceptAll")}
        </button>
      </div>
    </section>
  );
}

function describeOperation(operation: Operation, composition: Composition, t: Translate): string {
  const layer =
    "layerId" in operation
      ? composition.layers.find((candidate) => candidate.id === operation.layerId)
      : undefined;
  const target =
    layer?.name ?? ("layer" in operation ? operation.layer.name : t("ai.targetComposition"));
  switch (operation.type) {
    case "addLayer":
      return t("ai.operation.addLayer", {
        kind: operation.layer.kind,
        name: operation.layer.name,
      });
    case "removeLayer":
      return t("ai.operation.remove", { target });
    case "renameLayer":
      return `${target} → “${operation.name}”`;
    case "reorderLayer":
      return t("ai.operation.stackIndex", { target, index: operation.index });
    case "setProperty":
      return t("ai.operation.property", { target, path: operation.path, value: operation.value });
    case "addKeyframe":
      return t("ai.operation.keyframe", {
        target,
        path: operation.path,
        time: operation.keyframe.time.toFixed(2),
        value: operation.keyframe.value,
      });
    case "addEffect":
      return t("ai.operation.addEffect", { target, effect: operation.effect.name });
    case "removeEffect":
      return t("ai.operation.removeEffect", { target, id: operation.effectId.slice(0, 8) });
    case "setEffectParameter":
      return t("ai.operation.property", {
        target,
        path: operation.parameter,
        value: String(operation.value),
      });
    case "toggleLayer":
      return t("ai.operation.toggle", { target, field: operation.field });
    case "setTextAnimator":
      return t("ai.operation.toggle", { target, field: "textAnimator" });
    case "easeLayer":
      return t("ai.operation.ease", { target });
    case "setLayerTiming":
      return t("ai.operation.timing", {
        target,
        start: operation.inPoint.toFixed(2),
        end: operation.outPoint.toFixed(2),
      });
    default:
      return t("ai.operation.structured", { target });
  }
}

function verificationText(t: Translate, verification: VisualVerification): string {
  switch (verification) {
    case "verified_by_primary_model":
      return t("ai.verification.verified_by_primary_model");
    case "metrics_only":
      return t("ai.verification.metrics_only");
    case "not_verified":
      return t("ai.verification.not_verified");
  }
}

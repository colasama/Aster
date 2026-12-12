import { type CSSProperties, type KeyboardEvent, type Ref, useRef, useState } from "react";
import { cssFontFamily, resolveTextStyle } from "../../core/layers/text-style";
import type { NativeTextCaretLayout } from "../../core/rendering/native-text-caret";
import type { Layer } from "../../core/types";
import {
  caretAt,
  nearestStop,
  selectionPath,
  type TextStop,
  viewportTextHit,
} from "./viewport-text-caret";
import "./viewport-text-caret.css";

interface ViewportTextEditorProps {
  readonly caretLayout?: NativeTextCaretLayout;
  readonly label: string;
  readonly layer: Layer;
  readonly onCancel: () => void;
  readonly onChange: (value: string) => void;
  readonly onCommit: () => void;
  readonly ref?: Ref<HTMLTextAreaElement>;
  readonly transformMatrix: string;
  readonly value: string;
  readonly zoom: number;
}

export function ViewportTextEditor({
  caretLayout,
  label,
  layer,
  onCancel,
  onChange,
  onCommit,
  ref,
  transformMatrix,
  value,
  zoom,
}: ViewportTextEditorProps) {
  const [selection, setSelection] = useState({ start: 0, end: 0, upstream: false });
  const [composing, setComposing] = useState(false);
  const overlay = useRef<SVGSVGElement>(null);
  const drag = useRef<{ pointer: number; anchor: number } | undefined>(undefined);
  const layout =
    !composing &&
    caretLayout?.layerId === layer.id &&
    caretLayout.text === value &&
    caretLayout.lines.length
      ? caretLayout
      : undefined;
  const { fontSize, leading } = resolveTextStyle(layer);
  const style = viewportTextEditorStyle(
    layer,
    layout?.lines.length ?? value.split(/\r?\n/).length,
    zoom,
    transformMatrix,
  );
  const height = Math.max(1, Math.min(fontSize, leading > 0 ? leading : fontSize));
  const caret =
    layout && selection.start === selection.end
      ? caretAt(layout, selection.start, selection.upstream)
      : undefined;
  function readSelection(node: HTMLTextAreaElement, upstream?: boolean) {
    const start = node.selectionStart;
    const end = node.selectionEnd;
    setSelection((previous) =>
      upstream === undefined && previous.start === start && previous.end === end
        ? previous
        : { start, end, upstream: upstream ?? false },
    );
  }
  function select(node: HTMLTextAreaElement, anchor: number, stop: TextStop) {
    const { offset } = stop;
    node.setSelectionRange(
      Math.min(anchor, offset),
      Math.max(anchor, offset),
      anchor > offset ? "backward" : "forward",
    );
    readSelection(node, stop.upstream);
  }
  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || composing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onCommit();
    } else if (layout && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const node = event.currentTarget;
      const backward = node.selectionDirection === "backward";
      const focus = backward ? node.selectionStart : node.selectionEnd;
      const anchor = backward ? node.selectionEnd : node.selectionStart;
      const { row, x } = caretAt(layout, focus, selection.upstream);
      let stop: TextStop;
      switch (event.key) {
        case "ArrowUp":
          stop = row === 0 ? { offset: 0, upstream: false } : nearestStop(layout.lines[row - 1], x);
          break;
        case "ArrowDown":
          stop =
            row + 1 === layout.lines.length
              ? { offset: node.value.length, upstream: true }
              : nearestStop(layout.lines[row + 1], x);
          break;
        case "Home":
          stop = { offset: layout.lines[row].start, upstream: false };
          break;
        case "End":
          stop = { offset: layout.lines[row].end, upstream: true };
          break;
        default:
          return;
      }
      event.preventDefault();
      select(node, event.shiftKey ? anchor : stop.offset, stop);
    }
  }

  return (
    <>
      <textarea
        aria-label={label}
        className="viewport-text-editor"
        data-native-caret={layout ? "" : undefined}
        maxLength={20_000}
        onBlur={onCommit}
        onChange={(event) => {
          readSelection(event.currentTarget, false);
          onChange(event.currentTarget.value);
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={(event) => {
          readSelection(event.currentTarget);
          setComposing(false);
        }}
        onFocus={(event) => readSelection(event.currentTarget)}
        onSelect={(event) => readSelection(event.currentTarget)}
        onKeyDown={handleKey}
        onPointerDown={(event) => {
          event.stopPropagation();
          if (!layout || !overlay.current || event.button !== 0 || event.pointerType !== "mouse")
            return;
          const node = event.currentTarget;
          const hit = viewportTextHit(layout, overlay.current, event.clientX, event.clientY);
          if (hit === undefined) return;
          event.preventDefault();
          node.focus({ preventScroll: true });
          const current =
            node.selectionDirection === "backward" ? node.selectionEnd : node.selectionStart;
          const anchor = event.shiftKey ? current : hit.offset;
          drag.current = { pointer: event.pointerId, anchor };
          node.setPointerCapture(event.pointerId);
          select(node, anchor, hit);
        }}
        onPointerMove={(event) => {
          if (drag.current?.pointer !== event.pointerId || !layout || !overlay.current) return;
          const hit = viewportTextHit(layout, overlay.current, event.clientX, event.clientY);
          if (hit !== undefined) select(event.currentTarget, drag.current.anchor, hit);
        }}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
        ref={ref}
        spellCheck="true"
        style={{ ...style, caretColor: layout ? "transparent" : "#ffffff" }}
        value={value}
        wrap="soft"
      />
      {layout && (
        <svg
          ref={overlay}
          className="viewport-text-selection"
          aria-hidden="true"
          viewBox={`0 0 ${layer.size[0]} ${layer.size[1]}`}
          width={layer.size[0] * zoom}
          height={layer.size[1] * zoom}
          style={{ transform: transformMatrix }}
        >
          {caret ? (
            <line
              key={selection.start}
              x1={caret.x}
              x2={caret.x}
              y1={caret.y - height / 2}
              y2={caret.y + height / 2}
              vectorEffect="non-scaling-stroke"
              stroke="white"
              strokeWidth={1.25}
            />
          ) : (
            <path
              fill="#7097e466"
              d={selectionPath(layout, selection.start, selection.end, height)}
            />
          )}
        </svg>
      )}
    </>
  );
}

function viewportTextEditorStyle(
  layer: Layer,
  lineCount: number,
  zoom: number,
  transformMatrix: string,
): CSSProperties {
  const style = resolveTextStyle(layer);
  const contentHeight = lineCount * style.leading;
  const overflowOffset = Math.min(0, (layer.size[1] - contentHeight) / 2) * zoom;
  const verticalInset = Math.max(0, (layer.size[1] - contentHeight) / 2) * zoom;
  const horizontalInset = layer.size[0] * 0.03 * zoom;
  return {
    WebkitTextFillColor: "transparent",
    color: "transparent",
    fontFamily: cssFontFamily(style.fontFamily),
    fontSize: `${style.fontSize * zoom}px`,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle ?? "normal",
    height: `${Math.max(layer.size[1], contentHeight) * zoom}px`,
    left: 0,
    letterSpacing: `${style.tracking * zoom}px`,
    lineHeight: `${style.leading * zoom}px`,
    paddingBottom: 0,
    paddingLeft: `${horizontalInset}px`,
    paddingRight: `${horizontalInset}px`,
    paddingTop: `${verticalInset}px`,
    textAlign: style.alignment,
    top: 0,
    transform:
      overflowOffset === 0 ? transformMatrix : `${transformMatrix} translateY(${overflowOffset}px)`,
    transformOrigin: "0 0",
    width: `${layer.size[0] * zoom}px`,
  };
}

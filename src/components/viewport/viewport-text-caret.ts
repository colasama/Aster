import type {
  NativeTextCaretLayout,
  NativeTextCaretLine,
} from "../../core/rendering/native-text-caret";

export function caretAt(layout: NativeTextCaretLayout, index: number) {
  // A soft wrap may share an offset. Prefer the beginning of the next line.
  let row = layout.lines.length - 1;
  while (row > 0 && layout.lines[row].start > index) row--;
  const line = layout.lines[row];
  const span = line.spans.find(([, end]) => index < end);
  return { row, x: span?.[2] ?? line.spans.at(-1)?.[3] ?? line.x, y: line.y };
}

export function nearestStop(line: NativeTextCaretLine, x: number) {
  let distance = Infinity;
  let offset = line.start;
  for (const [start, end, from, to] of line.spans) {
    if (Math.abs(x - from) < distance) {
      offset = start;
      distance = Math.abs(x - from);
    }
    if (Math.abs(x - to) < distance) {
      offset = end;
      distance = Math.abs(x - to);
    }
  }
  return offset;
}

export function viewportTextHit(
  layout: NativeTextCaretLayout,
  svg: SVGSVGElement,
  x: number,
  y: number,
) {
  const transform = svg.getScreenCTM();
  if (!transform) return;
  const point = new DOMPoint(x, y).matrixTransform(transform.inverse());
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  const line = layout.lines.reduce((best, candidate) =>
    Math.abs(point.y - candidate.y) < Math.abs(point.y - best.y) ? candidate : best,
  );
  return nearestStop(line, point.x);
}

export function selectionPath(
  layout: NativeTextCaretLayout,
  start: number,
  end: number,
  height: number,
): string {
  const path: string[] = [];
  for (const line of layout.lines) {
    if (line.start >= end) break;
    const top = line.y - height / 2;
    for (const [a, b, from, to] of line.spans) {
      if (a >= end) break;
      if (b <= start) continue;
      const left = Math.min(from, to);
      const width = Math.max(1, Math.abs(to - from));
      path.push(`M${left} ${top}h${width}v${height}h${-width}Z`);
    }
    if (start <= line.end && end > line.end && line.spans.length === 0) {
      path.push(`M${line.x} ${top}h2v${height}h-2Z`);
    }
  }
  return path.join("");
}

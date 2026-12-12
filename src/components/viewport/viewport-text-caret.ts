import type {
  NativeTextCaretLayout,
  NativeTextCaretLine,
} from "../../core/rendering/native-text-caret";

export interface TextStop {
  offset: number;
  upstream: boolean;
}

export function caretAt(layout: NativeTextCaretLayout, index: number, upstream = false) {
  // Soft wraps and changes in text direction can give one UTF-16 offset two locations.
  // Retain the side hit by the pointer or reached via vertical navigation.
  let row = layout.lines.length - 1;
  while (row > 0 && layout.lines[row].start > index) row--;
  if (upstream && row > 0 && layout.lines[row - 1].end === index) row--;
  const line = layout.lines[row];
  const span = line.spans.find(([, end]) => index < end || (upstream && index === end));
  const x = span ? span[upstream && span[1] === index ? 3 : 2] : (line.spans.at(-1)?.[3] ?? line.x);
  return { row, x, y: line.y };
}

export function nearestStop(line: NativeTextCaretLine, x: number): TextStop {
  let distance = Infinity;
  let offset = line.start;
  let upstream = false;
  for (const [start, end, from, to] of line.spans) {
    if (Math.abs(x - from) < distance) {
      offset = start;
      upstream = false;
      distance = Math.abs(x - from);
    }
    if (Math.abs(x - to) < distance) {
      offset = end;
      upstream = true;
      distance = Math.abs(x - to);
    }
  }
  return { offset, upstream };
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

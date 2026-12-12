import ts from "typescript-compiler";
import type { SourceLocation } from "../../src/core/session/source-protocol";
import type { Project } from "../../src/core/types";

type Span = Pick<SourceLocation, "file" | "start" | "end" | "line" | "column">;
type Literal = Span & { path: string; value: string | number | boolean };
export type Site = Span & { literals: Literal[] };
export type Origin = [file: string, site: number];
export type Origins = [Origin | null, (Origin | null)[]][];

export function span(source: ts.SourceFile, node: ts.Node): Span {
  const start = node.getStart(source);
  const { line, character } = source.getLineAndCharacterOfPosition(start);
  return { file: source.fileName, start, end: node.end, line: line + 1, column: character + 1 };
}

function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

export function primitive(node: ts.Expression) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  )
    return -Number(node.operand.text);
}

function field(element: ts.ObjectLiteralElementLike) {
  const name = element.name;
  if (name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)))
    return name.text;
}

export function siteFor(
  source: ts.SourceFile,
  node: ts.Expression,
  helper: string | undefined,
): Site | undefined {
  let options: ts.Expression | undefined;
  if (ts.isCallExpression(node) && helper) {
    options = node.arguments[helper === "instance" || helper === "media" ? 2 : 1];
  } else if (
    ts.isObjectLiteralExpression(node) &&
    node.properties.some((prop) => ["layers", "transform", "kind"].includes(field(prop) ?? ""))
  ) {
    options = node;
  } else return;
  const literals: Literal[] = [];
  if (options) visit(options, []);
  return { ...span(source, node), literals };

  function visit(expression: ts.Expression, path: string[]) {
    const value = unwrap(expression);
    if (ts.isObjectLiteralExpression(value)) {
      // Earlier properties may be hidden by a spread or a computed key.
      const seen = new Set<string>();
      for (let index = value.properties.length - 1; index >= 0; index--) {
        const property = value.properties[index];
        const key = field(property);
        if (key === undefined) break;
        if (
          seen.has(key) ||
          key.includes(".") ||
          ["__proto__", "prototype", "constructor", "layers", "id"].includes(key)
        )
          continue;
        seen.add(key);
        if (!ts.isPropertyAssignment(property)) continue;
        let next =
          helper === "scene" && !path.length && key === "fps"
            ? ["frameRate", "numerator"]
            : [...path, key];
        if (
          helper &&
          !path.length &&
          ["position", "rotation", "scale", "anchor", "opacity"].includes(key)
        ) {
          next = ["transform", key];
          if (key === "rotation" && !ts.isArrayLiteralExpression(unwrap(property.initializer)))
            next.push("2");
        }
        visit(property.initializer, next);
      }
    } else if (ts.isArrayLiteralExpression(value)) {
      if (value.elements.length > 1024) return;
      for (const [index, item] of value.elements.entries()) {
        if (ts.isSpreadElement(item)) break;
        visit(item, [...path, String(index)]);
      }
    } else if (
      ts.isCallExpression(value) &&
      ts.isIdentifier(value.expression) &&
      value.expression.text === "keys"
    ) {
      for (const [index, frame] of value.arguments.entries()) {
        if (!ts.isArrayLiteralExpression(frame) || frame.elements.some(ts.isSpreadElement)) break;
        const framePath = [...path, "keyframes", String(index)];
        if (frame.elements[0]) visit(frame.elements[0], [...framePath, "time"]);
        if (frame.elements[1]) visit(frame.elements[1], [...framePath, "value"]);
      }
    } else {
      const literal = primitive(value);
      if (literal === undefined || !path.length) return;
      if (
        helper &&
        path[0] === "transform" &&
        (path[1] === "opacity" ? path.length === 2 : path.length === 3)
      )
        path.push("value");
      literals.push({ ...span(source, value), value: literal, path: path.join(".") });
    }
  }
}

function readPath(root: unknown, path: string): unknown {
  let current = root;
  for (const key of path.split(".")) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) return;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** Shared component bodies are useful navigation targets, but editing them changes multiple nodes. */
export function sourceLocations(
  project: Project,
  origins: Origins,
  modules: Map<string, { sites: Site[] }>,
): SourceLocation[] {
  const locations: SourceLocation[] = [];
  const bySite = new Map<Site, SourceLocation[]>();
  function record(origin: Origin | null, compositionId: string, layerId?: string) {
    if (!Array.isArray(origin) || !Number.isInteger(origin[1])) return;
    const site = modules.get(origin[0])?.sites[origin[1]];
    if (!site) return;
    const { literals: _, ...range } = site;
    const location = { ...range, compositionId, layerId };
    locations.push(location);
    const declarations = bySite.get(site) ?? [];
    declarations.push(location);
    bySite.set(site, declarations);
    return site;
  }
  const candidates = [];
  for (const [index, composition] of project.compositions.entries()) {
    const origin = origins[index];
    if (!origin) continue;
    const site = record(origin[0], composition.id);
    if (site)
      candidates.push({
        site,
        compositionId: composition.id,
        target: composition,
        layerId: undefined,
      });
    for (const [layerIndex, layer] of composition.layers.entries()) {
      const site = record(origin[1]?.[layerIndex], composition.id, layer.id);
      if (site)
        candidates.push({ site, compositionId: composition.id, target: layer, layerId: layer.id });
    }
  }
  for (const { site, compositionId, target, layerId } of candidates) {
    if (bySite.get(site)?.length !== 1) continue;
    for (const { value, ...literal } of site.literals) {
      if (readPath(target, literal.path) === value)
        locations.push({ ...literal, compositionId, layerId });
    }
  }
  return locations;
}

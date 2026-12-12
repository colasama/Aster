import ts from "typescript-compiler";
import { type Origin, type Origins, primitive } from "./locations";
import type { compileGraph } from "./modules";

/** A converted project can contain thousands of layers in independent literal
 * modules. Retain those values with their transformed source to avoid repeatedly
 * executing and serializing the entire graph for a one-property edit. */
interface LiteralDocument {
  value: Record<string, unknown>;
  refs: string[];
  origins: Origins[number];
}

export function readLiteralDocument(
  source: ts.SourceFile,
  sites: WeakMap<ts.Node, number>,
): LiteralDocument | undefined {
  const statements = source.statements;
  const last = statements[statements.length - 1];
  if (
    !last ||
    !ts.isExportAssignment(last) ||
    last.isExportEquals ||
    !ts.isAsExpression(last.expression)
  )
    return;
  const expression = last.expression.expression;
  if (!ts.isObjectLiteralExpression(expression)) return;
  const imports = new Map<string, string>();
  for (const node of statements.slice(0, -1)) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
    const clause = node.importClause;
    if (
      !clause?.name ||
      clause.isTypeOnly ||
      clause.namedBindings ||
      node.attributes ||
      imports.has(clause.name.text)
    )
      return;
    imports.set(clause.name.text, node.moduleSpecifier.text);
  }
  const refs: string[] = [];
  const origins: Origins[number] = [origin(expression), []];
  // An undefined result at any depth falls back to normal QuickJS module evaluation.
  function origin(node: ts.Node): Origin | null {
    const site = sites.get(node);
    return site === undefined ? null : [source.fileName, site];
  }
  function read(node: ts.Expression): unknown {
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isArrayLiteralExpression(node)) {
      const values = [];
      for (const item of node.elements) {
        const value = read(item);
        if (value === undefined) return;
        values.push(value);
      }
      return values;
    }
    if (!ts.isObjectLiteralExpression(node)) {
      const value = primitive(node);
      if (typeof value === "number" && !Number.isFinite(value)) return;
      return value === 0 ? 0 : value;
    }
    const result: Record<string, unknown> = {};
    for (const property of node.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        (!ts.isStringLiteral(property.name) && !ts.isIdentifier(property.name))
      )
        return;
      const key = property.name.text;
      if (key === "__proto__" || Object.hasOwn(result, key)) return;
      const field = property.initializer;
      if (node === expression && ts.isArrayLiteralExpression(field)) {
        if (key === "compositions") {
          for (const element of field.elements) {
            if (!ts.isIdentifier(element)) return;
            const ref = imports.get(element.text);
            if (!ref) return;
            imports.delete(element.text);
            refs.push(ref);
          }
          result[key] = [];
          continue;
        }
        if (key === "layers") origins[1] = field.elements.map(origin);
      }
      const value = read(field);
      if (value === undefined) return;
      result[key] = value;
    }
    return result;
  }
  const value = read(expression) as Record<string, unknown> | undefined;
  if (value && !imports.size) return { value, refs, origins };
}

export function literalGraph({ modules, imports }: ReturnType<typeof compileGraph>) {
  const entry = modules.get("project.ts")?.literal;
  const names = imports.get("project.ts");
  if (!entry?.refs.length || !names) return;
  const seen = new Set<string>();
  const compositions = [];
  const origins: Origins = [];
  for (const ref of entry.refs) {
    const name = names.get(ref);
    if (!name || seen.has(name)) return;
    seen.add(name);
    const module = modules.get(name)?.literal;
    if (!module || module.refs.length) return;
    compositions.push(module.value);
    origins.push(module.origins);
  }
  return { project: { ...entry.value, compositions }, origins };
}

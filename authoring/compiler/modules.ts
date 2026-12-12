import ts from "typescript-compiler";
import { readLiteralDocument } from "./literals";
import { type Site, siteFor, span } from "./locations";
import sdk from "./sdk.ts?raw";

const CORE = "@aster/core";
const ENTRY = "project.ts";
const helpers = new Set(["scene", "text", "shape", "instance", "media", "layer"]);
const compilerOptions: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  removeComments: true,
};

interface Module {
  literal?: ReturnType<typeof readLiteralDocument>;
  code: string;
  sites: Site[];
  imports: string[];
}

const core: Module = {
  code: ts.transpileModule(sdk, { compilerOptions }).outputText,
  sites: [],
  imports: [],
};

// Cache the most recent source for each reachable file. Resolutions are deliberately
// recomputed so adding, deleting or moving an import target cannot leave stale code.
const cache = new Map<string, { source: string; module: Module }>();

function transform(file: string, text: string): Module {
  const cached = cache.get(file);
  if (cached?.source === text) return cached.module;
  const sites: Site[] = [];
  let literal: Module["literal"];
  const siteNumbers = new WeakMap<ts.Node, number>();
  const imports: string[] = [];
  const trace: ts.TransformerFactory<ts.SourceFile> = (context) => (source) => {
    function reject(node: ts.Node, message: string): never {
      const { line, column } = span(source, node);
      throw new Error(`${file}:${line}:${column} — ${message}`);
    }
    const names = new Map<string, string>();
    const namespaces = new Set<string>();
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      const target = statement.moduleSpecifier;
      if (!target) continue;
      if (!ts.isStringLiteral(target)) reject(target, "Expected a static module name");
      imports.push(target.text);
      if (target.text !== CORE || !ts.isImportDeclaration(statement)) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings) continue;
      if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
      else
        for (const specifier of bindings.elements) {
          const name = (specifier.propertyName ?? specifier.name).text;
          if (helpers.has(name)) names.set(specifier.name.text, name);
        }
    }
    function identify(expression: ts.Expression) {
      if (ts.isIdentifier(expression)) return names.get(expression.text);
      if (
        ts.isPropertyAccessExpression(expression) &&
        ts.isIdentifier(expression.expression) &&
        namespaces.has(expression.expression.text) &&
        helpers.has(expression.name.text)
      )
        return expression.name.text;
    }
    function visit(node: ts.Node): ts.Node {
      if (node.kind === ts.SyntaxKind.ImportKeyword || ts.isImportEqualsDeclaration(node))
        reject(node, "Only static ES module imports are allowed");
      if (ts.isAwaitExpression(node)) reject(node, "Source projects must evaluate synchronously");
      if (ts.isIdentifier(node) && node.text === "__asterTrace")
        reject(node, "Reserved compiler name");
      const transformed = ts.visitEachChild(node, visit, context);
      if (!ts.isCallExpression(node) && !ts.isObjectLiteralExpression(node)) return transformed;
      const site = siteFor(
        source,
        node,
        ts.isCallExpression(node) ? identify(node.expression) : undefined,
      );
      if (!site) return transformed;
      const index = sites.push(site) - 1;
      siteNumbers.set(node, index);
      const factory = context.factory;
      return factory.createCallExpression(factory.createIdentifier("__asterTrace"), undefined, [
        transformed as ts.Expression,
        factory.createStringLiteral(file),
        factory.createNumericLiteral(index),
      ]);
    }
    const transformed = ts.visitEachChild(source, visit, context);
    literal = readLiteralDocument(source, siteNumbers);
    return transformed;
  };
  const result = ts.transpileModule(text, {
    compilerOptions,
    fileName: file,
    reportDiagnostics: true,
    transformers: { before: [trace] },
  });
  const diagnostic = result.diagnostics?.find((d) => d.category === ts.DiagnosticCategory.Error);
  if (diagnostic) {
    const start = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    throw new Error(
      `${file}:${1 + (start?.line ?? 0)}:${1 + (start?.character ?? 0)} — ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
    );
  }
  const module = { code: result.outputText, sites, imports, literal };
  cache.set(file, { source: text, module });
  return module;
}

function resolve(file: string, specifier: string, files: Record<string, string>): string {
  if (specifier === CORE) return CORE;
  const segments = file.split("/").slice(0, -1);
  if (!/^\.{1,2}\//.test(specifier) || /[\\:\0]/.test(specifier))
    throw new Error(
      `${file} — Only project-local imports and @aster/core are allowed: ${specifier}`,
    );
  for (const name of specifier.split("/")) {
    if (!name || name === ".") continue;
    if (name !== "..") segments.push(name);
    else if (!segments.pop()) throw new Error(`${file} — Import escapes project: ${specifier}`);
  }
  const path = segments.join("/").replace(/\.js$/, ".ts");
  for (const candidate of [path, `${path}.ts`, `${path}/index.ts`]) {
    if (
      candidate.endsWith(".ts") &&
      !candidate.endsWith(".d.ts") &&
      Object.hasOwn(files, candidate)
    )
      return candidate;
  }
  throw new Error(`${file} — Cannot resolve ${specifier}`);
}

export function compileGraph(files: Record<string, string>) {
  if (!Object.hasOwn(files, ENTRY)) throw new Error("Missing project.ts");
  const modules = new Map<string, Module>();
  const imports = new Map<string, Map<string, string>>();
  let length = 0;
  function load(file: string, depth: number) {
    if (modules.has(file)) return;
    length += files[file]?.length ?? 0;
    if (modules.size >= 1025 || depth > 64 || length > 64 * 1024 * 1024)
      throw new Error("Source module graph exceeds size or depth limit");
    const module = file === CORE ? core : transform(file, files[file]);
    modules.set(file, module);
    const resolved = new Map<string, string>();
    imports.set(file, resolved);
    for (const target of module.imports) {
      const name = resolve(file, target, files);
      resolved.set(target, name);
      load(name, depth + 1);
    }
  }
  try {
    load(ENTRY, 0);
    return { modules, imports };
  } finally {
    for (const file of cache.keys()) if (!modules.has(file)) cache.delete(file);
  }
}

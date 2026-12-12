import ts from "typescript-compiler";
import { getSdkDeclaration } from "./declarations";

const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.Preserve,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  types: [],
  strict: true,
  noEmit: true,
};
const root = "/project/";
const lib = "/typescript/";
const defaultLibrary = "lib.es2022.d.ts";

/** Semantic checking is opt-in. Imports, triple-slash references and automatic
 * package discovery must never read a file outside the supplied source tree. */
export function checkSourceTypes(files: Record<string, string>): void {
  const documents = new Map<string, string>();
  for (const [name, text] of Object.entries(files)) {
    if (name.endsWith(".ts") && !name.endsWith(".d.ts")) documents.set(root + name, text);
  }
  documents.set(`${root}sdk.d.ts`, getSdkDeclaration());
  const libraryDirectory = ts.getDefaultLibFilePath(options).replace(/[^/\\]+$/, "");
  function readFile(name: string) {
    if (documents.has(name)) return documents.get(name);
    // Only the compiler's own distribution supplies standard library declarations.
    if (!name.startsWith(lib)) return;
    const file = name.slice(lib.length);
    if (!/^lib\.[a-z0-9.]+\.d\.ts$/.test(file)) return;
    const text = ts.sys.readFile(libraryDirectory + file);
    if (text !== undefined) documents.set(name, text);
    return text;
  }
  const host: ts.CompilerHost = {
    getSourceFile(name, target) {
      const text = readFile(name);
      if (text !== undefined) return ts.createSourceFile(name, text, target);
    },
    getCurrentDirectory: () => root,
    getDefaultLibFileName: () => lib + defaultLibrary,
    getCanonicalFileName: (name) => name,
    getNewLine: () => "\n",
    useCaseSensitiveFileNames: () => true,
    writeFile: () => undefined,
    fileExists: (name) => readFile(name) !== undefined,
    readFile,
  };
  const program = ts.createProgram([...documents.keys()], options, host);
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (!diagnostics.length) return;
  const lines = diagnostics.slice(0, 8).map((d) => {
    const start = d.file?.getLineAndCharacterOfPosition(d.start ?? 0);
    const file = d.file?.fileName.replace(/^\/project\//, "") ?? "project.ts";
    const message = ts.flattenDiagnosticMessageText(d.messageText, "\n").slice(0, 800);
    return `${file}:${1 + (start?.line ?? 0)}:${1 + (start?.character ?? 0)} TS${d.code} — ${message}`;
  });
  if (diagnostics.length > lines.length)
    lines.push(`${diagnostics.length - lines.length} more diagnostics`);
  throw new Error(lines.join("\n"));
}

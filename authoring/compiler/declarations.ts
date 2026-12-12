import ts from "typescript-compiler";
import stack from "../../src/core/animation/text-animator-stack.ts?raw";
import selectors from "../../src/core/animation/text-selectors.ts?raw";
import shape from "../../src/core/layers/shape-graph.ts?raw";
import font from "../../src/core/project/project-fonts.ts?raw";
import cloner from "../../src/core/scene/cloner.ts?raw";
import { BLEND_MODES } from "../../src/core/types";
import native from "../../src/core/types.ts?raw";
import sdk from "./sdk.ts?raw";

let declaration: string | undefined;

/** Follow native type references so the editor and standalone projects share one schema. */
export function getSdkDeclaration(): string {
  if (declaration) return declaration;
  const definitions = new Map<string, ts.TypeAliasDeclaration | ts.InterfaceDeclaration>();
  for (const source of [native, stack, selectors, shape, font, cloner]) {
    for (const node of parse(source)) {
      if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
        definitions.set(node.name.text, node);
    }
  }
  const output = ['declare module "@aster/core" {'];
  function include(node: ts.Node) {
    if (ts.isIdentifier(node)) {
      const definition = definitions.get(node.text);
      if (definition) {
        definitions.delete(node.text);
        output.push(
          node.text === "BlendMode"
            ? "export type BlendMode = " +
                BLEND_MODES.map((mode) => JSON.stringify(mode)).join(" | ") +
                ";"
            : definition.getFullText().trim(),
        );
        include(definition);
      }
    }
    ts.forEachChild(node, include);
  }
  const result = ts.transpileDeclaration(sdk, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  for (const node of parse(result.outputText)) {
    if (ts.isImportDeclaration(node)) continue;
    include(node);
    output.push(node.getFullText().trim().replace("export declare ", "export "));
  }
  declaration = `${output.join("\n")}\n}\n`;
  return declaration;
}

function parse(source: string) {
  return ts.createSourceFile("module.ts", source, ts.ScriptTarget.ES2022, true).statements;
}

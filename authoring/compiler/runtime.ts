import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import {
  DefaultIntrinsics,
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSContext,
} from "quickjs-emscripten-core";
import type { Origins } from "./locations";
import type { compileGraph } from "./modules";

// A fresh QuickJS runtime per build shares only the WebAssembly instance. No host
// objects enter the context. Trace identities live outside the serialized document.
function initialize() {
  return newQuickJSWASMModuleFromVariant(
    newVariant(variant, { wasmMemory: new WebAssembly.Memory({ initial: 256, maximum: 2048 }) }),
  );
}
let engine: ReturnType<typeof initialize> | undefined;

const bootstrap = `
(() => {
  const origins = new WeakMap();
  const stringify = JSON.stringify;
  const mark = (value, file, site) => {
    if (typeof value === "function") return context => mark(value(context), file, site);
    if (value && typeof value === "object") origins.set(value, [file, site]);
    return value;
  };
  const finish = project => {
    const originsByIndex = project?.compositions?.map(scene =>
      [origins.get(scene), scene.layers?.map(layer => origins.get(layer))]);
    return stringify({project, origins: originsByIndex}, (_, value) => {
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite project number");
      return value;
    });
  };
  Object.defineProperty(globalThis, "__asterTrace", {value: mark});
  Object.defineProperty(globalThis, "__asterFinish", {value: finish});
  for (const fn of [function(){}, function*(){}, async function(){}, async function*(){}]) {
    Object.defineProperty(Object.getPrototypeOf(fn), "constructor", {value: undefined});
  }
  globalThis.Function = globalThis.eval = undefined;
  Math.random = () => { throw new Error("Use a seeded random generator"); };
})();`;

function run(vm: QuickJSContext, source: string, type: "module" | "global") {
  const result = vm.evalCode(source, "<aster>", { type });
  if (result.error) {
    try {
      const detail = vm.dump(result.error);
      const message =
        typeof detail?.message === "string"
          ? detail.message
          : typeof detail === "string"
            ? detail
            : "Source evaluation failed";
      const stack = typeof detail?.stack === "string" ? detail.stack : "";
      throw new Error(`${message}\n${stack}`.trim().slice(0, 2048));
    } finally {
      result.error.dispose();
    }
  }
  try {
    if (vm.typeof(result.value) === "string") return vm.getString(result.value);
  } finally {
    result.value.dispose();
  }
}

export async function evaluateGraph({
  modules,
  imports,
}: ReturnType<typeof compileGraph>): Promise<{ project: unknown; origins: Origins }> {
  engine ??= initialize();
  const wasm = await engine;
  const vm = wasm.newContext({ intrinsics: { ...DefaultIntrinsics, Date: false } });
  const deadline = Date.now() + 1500;
  try {
    vm.runtime.setMemoryLimit(64 * 1024 * 1024);
    vm.runtime.setMaxStackSize(512 * 1024);
    vm.runtime.setInterruptHandler(() => Date.now() >= deadline);
    vm.runtime.setModuleLoader(
      (name) => modules.get(name)?.code ?? { error: new Error("Unknown source module") },
      (base, name) =>
        base === "<aster>" && name === "./project.ts"
          ? "project.ts"
          : (imports.get(base)?.get(name) ?? { error: new Error("Undeclared module import") }),
    );
    run(vm, bootstrap, "global");
    run(
      vm,
      'import project from "./project.ts"; globalThis.__asterResult = __asterFinish(project);',
      "module",
    );
    const json = run(vm, "globalThis.__asterResult", "global");
    if (!json || json.length > 16 * 1024 * 1024)
      throw new Error("Expected a synchronous project up to 16 MiB");
    return JSON.parse(json);
  } finally {
    vm.dispose();
  }
}

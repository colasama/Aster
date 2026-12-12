import { isDeepStrictEqual } from "node:util";
import type { Animatable, Composition, Layer, Project } from "../../src/core/types";
import { getSdkDeclaration } from "../compiler/declarations";
import * as sdk from "../compiler/sdk";

export function sourceSupportFiles(): Record<string, string> {
  const config = {
    compilerOptions: {
      target: "ES2022",
      module: "Preserve",
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      noEmit: true,
      strict: true,
      types: [],
    },
    include: ["**/*.ts"],
  };
  return {
    "sdk.d.ts": getSdkDeclaration(),
    "tsconfig.json": `${JSON.stringify(config, null, 2)}\n`,
  };
}

export function exportSource(project: Project, compact = false): Record<string, string> {
  const files = sourceSupportFiles();
  const refs = project.compositions.map((composition) =>
    addComposition(files, composition, compact),
  );
  files["project.ts"] = projectModule(project, refs, compact);
  return files;
}

export function addComposition(
  files: Record<string, string>,
  composition: Composition,
  compact = false,
) {
  const slug = composition.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 48)
    .replace(/^-|-$/g, "");
  const stem = `compositions/scene${slug ? `-${slug}` : ""}`;
  const source = compositionModule(composition, compact);
  let file = `${stem}.ts`;
  for (let suffix = 2; file in files && files[file] !== source; suffix++)
    file = `${stem}-${suffix}.ts`;
  files[file] = source;
  return file;
}

export function compositionModule(composition: Composition, compact = false) {
  if (compact) return sceneModule(composition);
  return `export default ${literal(composition)} as import("@aster/core").Composition;\n`;
}

export function projectModule(
  { compositions, ...project }: Project,
  refs: string[],
  compact = false,
) {
  const names = refs.map((_, index) => `scene${index + 1}`);
  const imports = refs.map((file, index) => `import ${names[index]} from "./${file}";`);
  const defaults = compact
    ? sdk.project(project.id, { compositions: compositions.slice(0, 1) })
    : undefined;
  const options = defaults ? differences(project, defaults) : project;
  const fields = entries(options, "  ");
  fields.push(`compositions: [${names.join(", ")}]`);
  const body = `{\n  ${fields.join(",\n  ")},\n}`;
  if (defaults) {
    imports.unshift('import { project } from "@aster/core";');
    const extension = Object.keys(project).some(
      (key) => key !== "fonts" && !Object.hasOwn(defaults, key),
    )
      ? ' as import("@aster/core").ProjectOptions'
      : "";
    return `${imports.join("\n")}\n\nexport default project(${JSON.stringify(project.id)}, ${body}${extension});\n`;
  }
  return `${imports.join("\n")}\n\nexport default ${body} as import("@aster/core").Project;\n`;
}

// SDK field order also keeps ownership checks stable after a compile/save cycle.
function differences(value: object, defaults: object) {
  const fields = new Map(Object.entries(value));
  const baseline = new Map(Object.entries(defaults));
  const keys = new Set([...baseline.keys(), ...fields.keys()]);
  const options: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    const field = fields.get(key);
    if (field !== undefined && !isDeepStrictEqual(field, baseline.get(key))) options[key] = field;
  }
  return options;
}

function sceneModule(composition: Composition) {
  const { layers, ...settings } = composition;
  const defaults = sdk.scene(composition.id, { layers: [] });
  defaults.workArea = sdk.scene(composition.id, {
    duration: composition.duration,
    layers: [],
  }).workArea;
  const options = differences(settings, defaults);
  if (options.motionBlur)
    options.motionBlur = differences(composition.motionBlur, defaults.motionBlur);
  if (options.frameRate && composition.frameRate.denominator === 1) {
    options.fps = composition.frameRate.numerator;
    delete options.frameRate;
  }
  const helpers = new Set(["scene"]);
  const calls = layers.map((layer) => layerSource(layer, composition, helpers));
  const fields = entries(options, "  ");
  fields.push(calls.length ? `layers: [\n    ${calls.join(",\n    ")},\n  ]` : "layers: []");
  return `import { ${[...helpers].join(", ")} } from "@aster/core";\n\nexport default scene(${JSON.stringify(composition.id)}, {\n  ${fields.join(",\n  ")},\n});\n`;
}

function layerSource(layer: Layer, composition: Composition, helpers: Set<string>) {
  const { kind, id, transform, ...settings } = layer;
  const native = () => `${literal(layer, "    ")} as import("@aster/core").Layer`;
  if (kind !== "text" && kind !== "shape") return native();
  if (kind === "text" ? layer.text === undefined || !layer.textStyle : !layer.shape)
    return native();
  const create = (options: Pick<sdk.LayerOptions, "size"> = {}) =>
    (kind === "shape" ? sdk.shape(id, options) : sdk.text(id, { text: "", ...options }))(
      composition,
    );
  const defaults = create();
  const options = differences(settings, defaults);
  if (kind === "text") options.text = layer.text;
  if (options.textStyle && defaults.textStyle && layer.textStyle)
    options.textStyle = differences(layer.textStyle, defaults.textStyle);
  if (options.shape && defaults.shape && layer.shape)
    options.shape = differences(layer.shape, defaults.shape);

  let animated = false;
  const initial = options.size ? create({ size: layer.size }).transform : defaults.transform;
  for (const key of ["position", "anchor", "scale", "rotation", "opacity"] as const) {
    const property = transform[key];
    if (isDeepStrictEqual(property, initial[key])) continue;
    if (key === "opacity") {
      options.opacity = scalar(transform.opacity, `${id}/opacity/`);
      if (options.opacity === undefined) return native();
      animated ||= options.opacity instanceof Curve;
    } else {
      const vector = transform[key].map((axis, index) => scalar(axis, `${id}/${key}.${index}/`));
      if (vector.includes(undefined)) return native();
      animated ||= vector.some((axis) => axis instanceof Curve);
      if (key === "rotation" && vector[0] === 0 && vector[1] === 0) options.rotation = vector[2];
      else
        options[key] = isDeepStrictEqual(transform[key][2], initial[key][2])
          ? vector.slice(0, 2)
          : vector;
    }
  }
  helpers.add(kind);
  if (animated) helpers.add("keys");
  const call = `${kind}(${JSON.stringify(id)}, `;
  return `${call}${literal(options, "    ", call.length)})`;
}

class Curve {
  constructor(readonly frames: unknown[][]) {}
}

// keys() qualifies each key by its owning property. Arbitrary native IDs, tangent
// handles and other metadata need the original layer literal to survive unchanged.
function scalar(value: Animatable, prefix: string) {
  if (value.mode === "static") return value.value;
  const frames = [];
  for (const key of value.keyframes) {
    if (!key.id.startsWith(prefix) || key.spatialIn !== undefined || key.spatialOut !== undefined)
      return;
    const easing = key.interpolation === "bezier" ? key.easing : key.interpolation;
    if (!easing) return;
    const id = key.id.slice(prefix.length);
    const frame: unknown[] = [key.time, key.value];
    if (easing !== "linear" || id !== String(key.time)) frame.push(easing);
    if (id !== String(key.time)) frame.push(id);
    frames.push(frame);
  }
  return new Curve(frames);
}

function entries(value: object, indent: string) {
  return Object.entries(value)
    .filter(([, child]) => child !== undefined)
    .map(([key, child]) => {
      const name =
        key === "__proto__"
          ? '["__proto__"]'
          : /^[a-zA-Z_$][\w$]*$/.test(key)
            ? key
            : JSON.stringify(key);
      return `${name}: ${literal(child, indent)}`;
    });
}

// Keep tuples and static animatables on one line without formatting user-owned files.
function literal(value: unknown, indent = "", prefix = 0): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const next = `${indent}  `;
  if (value instanceof Curve) {
    const rows = value.frames.map((frame) => literal(frame, next));
    const body = rows.join(", ");
    if (body.length + next.length < 80) return `keys(${body})`;
    return `keys(\n${next}${rows.join(`,\n${next}`)},\n${indent})`;
  }
  const array = Array.isArray(value);
  if (array && value.length > 64 && typeof value[0] === "number") return JSON.stringify(value);
  const children = array ? value.map((child) => literal(child, next)) : entries(value, next);
  const [open, close] = array ? ["[", "]"] : ["{", "}"];
  if (!children.length) return open + close;
  const body = children.join(", ");
  if (
    (body.length + next.length + prefix <= 88 && !body.includes("\n")) ||
    (array && typeof value[0] === "number")
  )
    return array ? `[${body}]` : `{ ${body} }`;
  return `${open}\n${next}${children.join(`,\n${next}`)},\n${indent}${close}`;
}

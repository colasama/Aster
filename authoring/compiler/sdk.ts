// This module is compiled as guest code. Keep runtime dependencies out of the sandbox.
import type {
  Animatable,
  Composition,
  FootageSource,
  Keyframe,
  Layer,
  Project,
  ShapeSettings,
  TextStyle,
  Transform,
} from "../../src/core/types";

export type Scalar = number | Animatable;
export type Vector = [Scalar, Scalar, Scalar?];
export type Easing = "linear" | "step" | NonNullable<Keyframe["easing"]>;
export type Frame = [time: number, value: number, easing?: Easing, key?: string];

/** Key times are seconds. Easing belongs to the outgoing segment. */
export function keys(...frames: Frame[]): Animatable {
  if (!frames.length) throw new Error("keys() requires at least one frame");
  return {
    mode: "animated",
    keyframes: frames.map(([time, value, easing = "linear", key]) => ({
      id: key ?? String(time),
      time,
      value,
      ...(typeof easing === "string"
        ? { interpolation: easing }
        : { interpolation: "bezier", easing }),
    })),
  };
}

export function tween(
  from: number,
  to: number,
  start: number,
  duration: number,
  easing: Easing = [0.16, 1, 0.3, 1],
): Animatable {
  return keys([start, from, easing, "start"], [start + duration, to, "linear", "end"]);
}

export function fadeIn(start = 0, duration = 0.4): Animatable {
  return tween(0, 100, start, duration);
}

export function fadeOut(start: number, duration = 0.4): Animatable {
  return tween(100, 0, start, duration);
}

/** Shift a reusable animation in seconds without changing its key identities. */
export function delay(track: Animatable, seconds: number): Animatable {
  if (track.mode === "static") return track;
  return {
    mode: "animated",
    keyframes: track.keyframes.map((frame) => ({ ...frame, time: frame.time + seconds })),
  };
}

function count(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Expected a non-negative integer count");
  return value;
}

/** Build repeated elements with a time offset in seconds between each start. */
export function stagger<T>(
  length: number,
  interval: number,
  build: (index: number, start: number) => T,
  start = 0,
): T[] {
  return Array.from({ length: count(length) }, (_, index) =>
    build(index, start + index * interval),
  );
}

/** Row-major layer positions measured from the first cell's center in pixels. */
export function grid(
  columns: number,
  rows: number,
  [dx, dy]: readonly [number, number],
  [x, y]: readonly [number, number] = [0, 0],
): [number, number][] {
  return Array.from({ length: count(columns) * count(rows) }, (_, i) => [
    x + (i % columns) * dx,
    y + Math.floor(i / columns) * dy,
  ]);
}

export type LayerOptions = Partial<
  Omit<Layer, "id" | "kind" | "transform" | "textStyle" | "shape">
> & {
  position?: Vector;
  anchor?: Vector;
  scale?: Vector;
  rotation?: Vector | Scalar;
  opacity?: Scalar;
};
export type LayerBuilder = (context: Pick<Composition, "width" | "height" | "duration">) => Layer;

function scalar(value: Scalar, path: string): Animatable {
  if (typeof value === "number") return { mode: "static", value };
  if (value.mode === "static") return value;
  return {
    mode: "animated",
    keyframes: value.keyframes.map((frame) => ({ ...frame, id: `${path}/${frame.id}` })),
  };
}

function vector([x, y, z]: Vector, path: string, last = 0): Transform["position"] {
  return [scalar(x, `${path}.0`), scalar(y, `${path}.1`), scalar(z ?? last, `${path}.2`)];
}

function buildLayer(id: string, kind: Layer["kind"], options: LayerOptions): LayerBuilder {
  return ({ width, height, duration }) => {
    const {
      size = [240, 240],
      position = [width / 2, height / 2],
      anchor = [size[0] / 2, size[1] / 2],
      scale = [100, 100],
      rotation = 0,
      opacity = 100,
      ...fields
    } = options;
    return {
      name: id,
      visible: true,
      locked: false,
      solo: false,
      motionBlur: false,
      threeDimensional: false,
      inPoint: 0,
      outPoint: duration,
      blendMode: "normal",
      color: [1, 1, 1, 1],
      effects: [],
      ...fields,
      id,
      kind,
      size,
      transform: {
        position: vector(position, `${id}/position`),
        anchor: vector(anchor, `${id}/anchor`),
        rotation: vector(Array.isArray(rotation) ? rotation : [0, 0, rotation], `${id}/rotation`),
        scale: vector(scale, `${id}/scale`, 100),
        opacity: scalar(opacity, `${id}/opacity`),
      },
    };
  };
}

export type TextOptions = LayerOptions & { text: string; textStyle?: Partial<TextStyle> };

export function text(id: string, options: TextOptions): LayerBuilder {
  const { textStyle, ...fields } = options;
  const create = buildLayer(id, "text", { size: [1200, 260], ...fields });
  return (context) => ({
    ...create(context),
    textStyle: {
      fontFamily: "Inter, Segoe UI, sans-serif",
      fontSize: 96,
      fontWeight: 700,
      alignment: "center",
      tracking: 0,
      leading: 116,
      strokeWidth: 0,
      strokeColor: [0, 0, 0, 1],
      ...textStyle,
    },
  });
}

export type ShapeOptions = LayerOptions & { shape?: Partial<ShapeSettings> };

export function shape(id: string, options: ShapeOptions = {}): LayerBuilder {
  const { shape, ...fields } = options;
  const create = buildLayer(id, "shape", fields);
  return (context) => ({
    ...create(context),
    shape: {
      kind: "rectangle",
      roundness: 0,
      strokeWidth: 0,
      strokeColor: [1, 1, 1, 1],
      fillMode: "solid",
      gradientColor: [0.2, 0.45, 1, 1],
      gradientAngle: 0,
      dashLength: 0,
      dashGap: 0,
      lineCap: "round",
      lineJoin: "round",
      ...shape,
    },
  });
}

/** Include the referenced composition in project.compositions. */
export function instance(
  id: string,
  source: Composition,
  options: LayerOptions = {},
): LayerBuilder {
  return buildLayer(id, "precomposition", {
    size: [source.width, source.height],
    ...options,
    sourceCompositionId: source.id,
  });
}

/** Include the referenced asset in project.sources. */
export function media(id: string, source: FootageSource, options: LayerOptions = {}): LayerBuilder {
  const kind = source.kind === "video" || source.kind === "audio" ? source.kind : "image";
  return buildLayer(id, kind, {
    size: source.kind === "audio" ? [0, 0] : [source.width, source.height],
    visible: kind !== "audio",
    ...(kind === "image"
      ? {}
      : {
          audioEnabled: true,
          audio: { levelsDb: [0, 0], pan: 0, muted: false, reversed: false },
        }),
    ...options,
    sourceId: source.id,
  });
}

export type NativeLayerOptions =
  | ({ kind: "adjustment" } & Pick<
      LayerOptions,
      "name" | "inPoint" | "outPoint" | "visible" | "locked" | "solo" | "effects"
    >)
  | (Omit<LayerOptions, "solid" | "camera" | "light" | "mesh" | "generator"> &
      (
        | { kind: "null" | "solid" }
        | { kind: "camera"; camera: NonNullable<Layer["camera"]>; position: Vector }
        | { kind: "light"; light: NonNullable<Layer["light"]> }
        | { kind: "mesh"; mesh: NonNullable<Layer["mesh"]> }
        | { kind: "generator"; generator: NonNullable<Layer["generator"]> }
      ));

/** Other native layer kinds. Solids and adjustments default to the scene bounds. */
export function layer(id: string, options: NativeLayerOptions): LayerBuilder {
  const { kind } = options;
  if (kind === "adjustment") {
    return (context) =>
      buildLayer(id, kind, {
        ...options,
        size: [context.width, context.height],
        anchor: [0, 0],
        color: [0, 0, 0, 0],
      })(context);
  }
  if (kind === "solid") {
    return (context) => {
      const size = options.size ?? [context.width, context.height];
      const color = options.color ?? [1, 1, 1, 1];
      return buildLayer(id, kind, {
        ...options,
        size,
        color,
        solid: { width: size[0], height: size[1], color },
      })(context);
    };
  }
  if (kind === "null")
    return buildLayer(id, kind, { size: [100, 100], color: [0, 0, 0, 0], ...options });
  return buildLayer(id, kind, {
    threeDimensional: kind !== "generator",
    size: kind === "camera" ? [0, 0] : [720, 720],
    ...options,
  });
}

export type SceneOptions = Partial<Omit<Composition, "id" | "layers" | "motionBlur">> & {
  layers: (LayerBuilder | Layer)[];
  fps?: number;
  motionBlur?: Partial<Composition["motionBlur"]>;
};

/** Layers use the editor's stacking order (front to back). */
export function scene(id: string, options: SceneOptions): Composition {
  const {
    fps = 30,
    duration = 5,
    width = 1920,
    height = 1080,
    layers,
    motionBlur,
    ...fields
  } = options;
  return {
    name: id,
    frameRate: { numerator: fps, denominator: 1 },
    workArea: { start: 0, end: duration },
    background: [0, 0, 0, 1],
    ...fields,
    id,
    width,
    height,
    duration,
    motionBlur: {
      enabled: false,
      shutterAngle: 180,
      shutterPhase: -90,
      samplesPerFrame: 8,
      adaptiveSampleLimit: 32,
      ...motionBlur,
    },
    layers: layers.map((layer) =>
      typeof layer === "function" ? layer({ width, height, duration }) : layer,
    ),
  };
}

export type ProjectOptions = Partial<Omit<Project, "id" | "schemaVersion">> &
  Pick<Project, "compositions">;

export function project(id: string, options: ProjectOptions): Project {
  const keys = new Set<string>();
  for (const composition of options.compositions) {
    for (const layer of composition.layers) {
      if (keys.has(layer.id)) throw new Error(`Duplicate layer key: ${layer.id}`);
      keys.add(layer.id);
    }
  }
  return {
    name: id,
    activeCompositionId: options.compositions[0]?.id,
    sources: [],
    folders: [],
    itemFolderIds: {},
    commandLog: [],
    updatedAt: "1970-01-01T00:00:00.000Z",
    ...options,
    id,
    schemaVersion: 10,
  };
}

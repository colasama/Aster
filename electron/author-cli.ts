import { execFile } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { lstatSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { EditError } from "../src/ai/edit-limits.js";
import type { SourceRequest } from "../src/desktop/source-protocol.js";
import { type RenderRequest, renderProject } from "./author-render.js";
import { authorRuntime } from "./author-runtime.js";
import { SourceClient } from "./source-client.js";
import { watchSource } from "./source-watch.js";

const help = `Aster · TypeScript projects

  aster init [root]                     Create a starter project
  aster check [root]                    Type-check and validate without writing a build
  aster inspect [root]                  Locate compositions or layers in source
  aster build [root]                    Compile to .aster/project.json
  aster watch [root]                    Rebuild on source and asset changes
  aster preview [root] --out frame.png  Sample a frame or contact sheet
  aster render [root] --out movie.mp4   Render the composition, optionally with --audio
  aster render [root] --out still.png   Export a full-resolution frame
  aster freeze [root] --out directory   Pin native rendering dependencies and collect assets
  aster save [root] --out directory     Save a native snapshot with assets
  aster from-project <bundle> <root>    Convert a native directory to source

Root defaults to the current directory. Output paths are relative to the current
directory. Use export as an alias for render. Choose a new render output path.

  --at <seconds>  PNG sample time (default 0). Preview accepts a list like 0,1,2
  --size <px>     Preview max edge (64–2048) or sheet cell width (64–640)
  --composition <id>  Inspect one composition's layers
  --layer <id>    Find a layer by its stable ID
  --offset <n>    Skip n entries when inspecting (32 per page)
  --json          Write one compact JSON object per result, including errors
`;

const json = process.argv.includes("--json");
const controller = new AbortController();
const { signal } = controller;
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (json)
    console.log(
      JSON.stringify({
        ok: false,
        code: error instanceof EditError ? error.code : undefined,
        error: message,
      }),
    );
  else console.error(message);
}

async function watch(root: string, build: () => Promise<void>) {
  const events = new EventEmitter();
  const changed = () => events.emit("change");
  const close = watchSource(root, changed);
  signal.addEventListener("abort", changed);
  try {
    while (!signal.aborted) {
      // Coalesce any edits made during a build into one subsequent build.
      const next = once(events, "change");
      await build().catch(failure);
      await next;
    }
  } finally {
    close();
  }
}

function outputRequest(
  command: string,
  options: { out?: string; at?: string; size?: string; audio?: boolean },
): RenderRequest | undefined {
  const { out, at, size, audio } = options;
  const preview = command === "preview";
  const render = command === "render" || command === "export";
  const snapshot = command === "save" || command === "freeze";
  if (!preview && !render && !snapshot) {
    if (out !== undefined || at !== undefined || size !== undefined || audio)
      throw new Error(`${command} does not accept output options`);
    return;
  }
  if (!out) throw new Error(`${command} requires --out`);
  if (!preview && size !== undefined) throw new Error("--size requires preview");
  if (render && extname(out).toLowerCase() === ".mp4") {
    if (at !== undefined) throw new Error("--at requires a PNG output");
    return { kind: "mp4", audio: !!audio };
  }
  if (audio) throw new Error("--audio requires an MP4 output");
  if (snapshot) {
    if (at !== undefined) throw new Error("--at requires a PNG output");
    return;
  }
  if (extname(out).toLowerCase() !== ".png")
    throw new Error(
      preview ? "Preview requires a .png path" : "Render requires a .png or .mp4 path",
    );
  const times = (at ?? "0").split(",").map((value) => {
    const t = Number(value);
    if (!value.trim() || !Number.isFinite(t) || t < 0 || t > 86_400)
      throw new Error("--at expects seconds between 0 and 86400");
    return t;
  });
  if (times.length > 64) throw new Error("A contact sheet supports at most 64 samples");
  if (render) {
    if (times.length !== 1) throw new Error("Use preview for multiple times");
    return { kind: "still", time: times[0] };
  }
  const limit = times.length === 1 ? 2048 : 640;
  const pixels = size === undefined ? undefined : Number(size);
  if (pixels !== undefined && (!Number.isInteger(pixels) || pixels < 64 || pixels > limit))
    throw new Error(`--size expects an integer between 64 and ${limit}`);
  return { kind: "preview", times, size: pixels };
}

async function freeze(client: SourceClient, root: string, destination: string) {
  if (lstatSync(destination, { throwIfNoEntry: false }))
    throw new Error("Choose a new render bundle directory");
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(join(parent, ".aster-freeze-"));
  try {
    const result = await client.request({ type: "snapshot", root, destination: stage });
    const { activeCompositionId } = JSON.parse(await readFile(join(stage, "project.json"), "utf8"));
    await promisify(execFile)(
      authorRuntime().renderer,
      ["freeze", "--project", stage, "--composition", activeCompositionId],
      { signal, timeout: 125000, windowsHide: true },
    ).catch((error) => {
      throw new Error(error.stdout || error.message);
    });
    signal.throwIfAborted();
    await rename(stage, destination);
    return { ...result, bundle: destination, compositionId: activeCompositionId };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function main() {
  const {
    values,
    positionals: [command, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      composition: { type: "string" },
      layer: { type: "string" },
      offset: { type: "string" },
      out: { type: "string", short: "o" },
      at: { type: "string" },
      size: { type: "string" },
      audio: { type: "boolean" },
    },
  });
  if (!command || command === "help" || values.help) {
    process.stdout.write(help);
    return;
  }
  if (
    command !== "inspect" &&
    (values.composition !== undefined || values.layer !== undefined || values.offset !== undefined)
  )
    throw new Error("--composition, --layer and --offset require inspect");
  const render = outputRequest(command, values);
  const out = values.out ? resolve(values.out) : undefined;
  if (render && out && lstatSync(out, { throwIfNoEntry: false }))
    throw new Error(`Output already exists: ${out}`);
  const root = resolve(args[0] ?? ".");
  let request: SourceRequest;
  if (command === "from-project") {
    if (args.length !== 2) throw new Error("Expected from-project <bundle> <root>");
    request = { type: "convert", bundle: root, root: resolve(args[1]) };
  } else {
    if (args.length > 1) throw new Error(`${command} accepts only one project root`);
    if (command === "inspect") {
      const offset = Number(values.offset ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0)
        throw new Error("--offset must be a non-negative integer");
      request = {
        type: "inspect",
        root,
        offset,
        compositionId: values.composition,
        layerId: values.layer,
      };
    } else if ((command === "save" || command === "freeze") && out)
      request = { type: "snapshot", root, destination: out };
    else if (command === "init" || command === "check") request = { type: command, root };
    else if (render || command === "build" || command === "watch")
      request = { type: "build", root };
    else throw new Error(`Unknown command "${command}". Run aster --help`);
  }

  const client = new SourceClient();
  const run = async () => {
    const result =
      command === "freeze" && out ? await freeze(client, root, out) : await client.request(request);
    const output = render && out ? await renderProject(result.bundle, out, render, signal) : {};
    if (json)
      console.log(
        JSON.stringify({ ok: true, command, ...result, files: result.files.length, ...output }),
      );
    else if (result.items) {
      for (const { file, line, id, kind, name, compositionId } of result.items)
        console.log(
          [file ? `${file}:${line}` : "generated", kind, compositionId, id, name]
            .filter(Boolean)
            .join(" · "),
        );
      if (result.nextOffset) console.log(`More entries with --offset ${result.nextOffset}`);
    } else {
      const destination = out ?? (request.type === "build" ? result.bundle : result.root);
      console.log(
        `${result.name} · ${result.compositions} compositions · ${result.layers} layers · ${destination}`,
      );
    }
  };
  try {
    if (command === "watch") await watch(root, run);
    else await run();
  } finally {
    await client.close();
  }
}

try {
  await main();
} catch (error) {
  if (!signal.aborted) {
    failure(error);
    process.exitCode = 1;
  }
}
if (signal.aborted) process.exitCode = 130;

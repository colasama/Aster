# TypeScript projects

Open the folder containing `project.ts` in the desktop editor. Saving a new project to an empty
folder creates editable TypeScript and local SDK declarations. **Save As** copies the code, any
overrides and referenced assets into a new folder. The [Blue Hour example](../examples/source/project.ts)
uses two modules, a nested composition and 48 animated ticks. The [Iris sample](../examples/iris/project.ts)
is also the startup project. Render its poster with
`pnpm -s aster render examples/iris --at 0 --out Iris.png`. The desktop uses a WebP copy of this
frame in `public/iris.webp`. The standalone web preview plate in `public/iris-silk.webp` uses just the
`bloom` layer of the same frame at 1280 × 720.

## Start a project

From a checkout, run `pnpm build` once. Use `pnpm -s aster` for the commands below. To build
the standalone Studio package, run `node scripts/package-studio.mjs`. Install Node 22.16 or
later on `PATH` and run `bin/aster-cli` (`bin/aster-cli.exe` on Windows) from that package.
Desktop builds include the launcher under `resources/bin`, or `Aster.app/Contents/Resources/bin`
on macOS.

```sh
pnpm -s aster init ./intro
pnpm -s aster check ./intro
pnpm -s aster preview ./intro --at 0,0.25,1 --out intro-sheet.png
pnpm -s aster render ./intro --out intro.mp4
```

Replace `intro/project.ts` with a module like this one. The editor watches saved changes.

```ts
import { fadeIn, project, scene, text, tween } from "@aster/core";

export default project("intro", {
  name: "Morning",
  compositions: [
    scene("main", {
      duration: 4,
      fps: 30,
      layers: [
        text("title", {
          text: "FIRST LIGHT",
          position: [960, tween(600, 540, 0, 0.6)],
          opacity: fadeIn(0, 0.4),
          textStyle: { fontSize: 108 },
        }),
      ],
    }),
  ],
});
```

Times use seconds. Positions use pixels, rotation uses degrees and opacity and scale use percentages.
Layers are ordered front to back. The first composition is active by default. Set
`activeCompositionId` in the project options to change the default render target. Opening another
composition in the editor only changes the current view.

Use stable, unique IDs for SDK compositions and layers. Derive the ID of a generated element from
its content key so insertions and reordering keep the same target. Use functions for components
and static relative imports for shared values. Reuse a composition through `instance` and include
the referenced composition in the project. Declare sources in `project.sources` and pass a source
to `media`. The editor can import and collect files into `assets/`.

| SDK function | Purpose |
| --- | --- |
| `project`, `scene` | Project defaults, composition dimensions, timing, layers and metadata |
| `text`, `shape`, `media`, `instance` | Text, vector graphics, footage and nested compositions |
| `layer` | Solid, adjustment, null, light, camera, mesh and generator layers |
| `keys`, `tween`, `fadeIn`, `fadeOut`, `delay` | Time-addressable keyframes and reusable animations |
| `grid`, `stagger` | Row-major positions and repeated elements with offset start times |

## Edit from the timeline and code panel

Select a layer and choose **Code** in the toolbar. The panel follows the selection while the
buffer is clean. Move the caret into a layer declaration and click the layer name in the footer
to select it on the timeline. Use Cmd+S or Ctrl+S to apply the file. Invalid drafts stay in the
panel. An external edit never replaces a pending text draft. If its base revision changed, copy
the draft before reloading.

The timeline displays drag previews immediately. Only a committed edit enters the save queue.
Escape restores the exact starting project. Commits are grouped over a 220 ms idle interval.
Save explicitly to flush the queue. Undo and redo also write through.

- A unique literal is patched at its source span. Aster recompiles the candidate before committing
  it, so a shared value cannot silently change a second layer.
- Aster can rewrite the structure of a generated module while it matches the original printer.
  Editing that structure by hand gives the file the same treatment as any hand-authored module.
  Detached scene files stay on disk.
- Computed values, shared builder calls and ambiguous structural changes use `overrides.json`.
  For instance, moving one generated tick leaves the loop intact. Reverting the property to its
  compiled value removes the override. Open the file from the panel to inspect or remove an entry.
- External edits reload the last valid build, keeping the playhead and surviving selections.
  Loading changed source starts a fresh timeline history. Unrelated concurrent edits merge.
  Conflicting edits leave the source untouched and mark the code button. Resolve the conflict in
  the files or choose reload and confirm discarding pending timeline edits.

## Session and save boundaries

[ProjectSession](../src/core/session/project-session.ts) owns the current document and the
last 100 undo steps. The desktop keeps selection, playhead and zoom in its view. A gesture
reapplies each sample to its starting document. Each sample, cancellation, commit, undo and
redo advances the live revision so an older proposal cannot overwrite newer work. The saved
revision follows a cancelled gesture if the underlying document was already clean.

Programmatic commits require a base revision and request ID. Retrying the same request returns
its receipt while it remains in the 128-entry cache. A retry after eviction fails the revision
check. A load starts a fresh history and receipt cache.

[SourceSession](../src/core/session/source-session.ts) subscribes to committed changes. Desktop
saves automatically after the idle interval. An independent MCP session watches source files
and reloads valid external changes while clean. Pending changes stay local until an explicit
save. Each save compares the source revision with disk and rebases unrelated changes. A merged
save reloads the combined document, so `currentRevision` can advance past `savedRevision`.
Aster writers claim the project under `.aster/` during the final digest check and
publication. An overlapping writer can retry after the other save finishes. Claims from exited
processes are cleared on the next write. A failed save keeps local changes pending.

## CLI reference

The root defaults to the current directory. Output paths are relative to the working directory.
Choose a new destination for renders and an empty directory for new projects or snapshots.

| Command | Result |
| --- | --- |
| `init [root]` | Create a standalone starter with SDK types and an initial build |
| `check [root]` | Check TypeScript and validate the compiled document without writing files |
| `inspect [root]` | List up to 32 compositions with IDs and source locations |
| `inspect [root] --composition main` | List layers, optionally paged with `--offset 32` |
| `inspect [root] --layer title` | Locate a layer across modules, optionally scoped to one composition |
| `build [root]` | Generate the native render snapshot and referenced assets in `.aster/` |
| `watch [root]` | Rebuild on changes until interrupted. The desktop editor already watches its open root |
| `preview [root] --at 0,0.5,2 --size 360 --out sheet.png` | Sample one time or up to 64 times in one native GPU session |
| `render [root] --at 1 --out still.png` | Export one full-resolution frame |
| `render [root] --out movie.mp4 --audio` | Export the active composition with audio. `export` is an alias |
| `save [root] --out folder` | Export a standalone render snapshot with collected assets |
| `freeze [root] --out folder` | Collect a snapshot and pin the [native render dependencies](BUILD_AND_FEATURES.md#independent-studio-and-render-distributions) |
| `from-project bundle root` | Convert a directory containing `project.json` to editable source modules |

Add `--json` for one compact result per request. For automated editing, locate a layer with
`inspect`, edit its module, run `check` and request a single contact sheet. Use
[MCP](AUTOMATION.md) for independent staged edits or to connect to an open editor.

## Files and evaluation

Keep `project.ts`, imported TypeScript modules, `overrides.json` when present, and referenced
`assets/` together. The generated `sdk.d.ts` and `tsconfig.json` enable editor completion.
The ignored `.aster/` directory holds the render snapshot, asset copies and recovery data.
A packed native archive contains the compiled scene and assets. Share the source folder to
preserve functions, modules and comments.

The compiler resolves static relative imports and the built-in `@aster/core` SDK. It excludes
hidden folders, `node_modules`, assets and declaration files from the executable project graph.
Project code runs synchronously in an isolated QuickJS runtime without Node APIs, network
access or a wall clock. Use seeded functions for procedural variation. The graph is limited to
1,024 source files, 64 MiB and 64 import levels. Dynamic evaluation has a 1.5 second deadline,
a 64 MiB heap, a 512 KiB stack and a 16 Mi-character serialized output limit. Literal-only
scene modules have a cached evaluation path. The renderer evaluates the resulting snapshot at
the requested time. Playback never executes the TypeScript modules.

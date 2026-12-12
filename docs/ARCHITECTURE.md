# Architecture

Aster separates editing from execution. A TypeScript session owns a project and its history.
Rust evaluates an admitted scene at a requested time, shapes text, composites on the GPU and
encodes exports. The desktop presents completed frames and keeps interaction state locally.
A command-line invocation can render a source project without starting the desktop.

## Processes

| Process | Owns |
| --- | --- |
| Electron renderer (sandboxed) | React controls, selection, playhead, a local project session and WebGPU presentation |
| Studio on Node | Source CLI, isolated MCP sessions, authorized media, job preparation and publication |
| Source worker | TypeScript module graph, isolated evaluation, source locations, writeback and native snapshots |
| Electron main | Window, preferences, file access, asset protocol, native preview broker, render queue |
| `aster-desktop-bridge` | JSON-lines sidecar for project I/O, font discovery, media import and plugins |
| `aster-render-cli preview-project` | Native preview session with shared surfaces and explicit RGBA or PNG capture |
| `aster-render-cli query` | CPU evaluation of time-addressed visibility, transforms and scene instances |
| `aster-render-cli sample` | Native PNG samples, measurements and labeled contact sheets |
| `aster-render-cli freeze` and `export` | Dependency verification, immutable jobs and atomic output publication |
| Pi agent (utility process) | AI tools brokered through the renderer application service |

The renderer reaches native capabilities only through context-isolated preload APIs, a main-process
command allowlist, and the bridge. Local media is served through `aster-asset://`, whose path set is
filled only from validated admissions. Sandboxed preloads are CommonJS because Electron does not load
ESM in sandboxed preload scripts.

The [independent distributions](BUILD_AND_FEATURES.md#independent-studio-and-render-distributions)
separate source compilation and automation from native execution. Render can verify and execute a
frozen project on a machine with the recorded dependencies and a supported GPU.

## Session boundaries

`ProjectSession` applies operations synchronously and publishes revisions. Desktop gestures
and MCP workspaces retain a base document. Only committed changes enter history. A stale
workspace can still be inspected, but a commit must match the current revision. `SourceSession`
coordinates filesystem changes, save and recovery independently of React. It shares source
locking, conflict detection and writeback across desktop and independent MCP clients.

The attached MCP transport uses the opt-in desktop listener. Independent MCP calls go from
stdio directly to the same router and application service. Each host supplies its own media
permissions, file access and disposable QuickJS workers. Both enqueue through the same media
capture transaction. A single CLI export can prepare and publish a job directly. The renderer
receives normalized documents and approved assets. It never executes authoring code.

## Launch and sample project

The [Iris source project](../examples/iris/project.ts) uses the same TypeScript SDK as the CLI.
Vite resolves the SDK locally at build time. Each new sample gets an independent project ID and
a copy of the compiled scene, with no source watcher or writable path. Its first frame doubles
as the local splash and start artwork and covers the untouched viewport until the first render.
The native renderer evaluates the Iris Silk phase from the composition clock. The development-only
web editor uses a still of the silk layer and continues to evaluate the other layer transforms.
[Desktop lifecycle](DESKTOP_FOUNDATIONS.md#window-and-file-lifecycle) covers launch ordering.

## Source authoring

The [desktop editor and CLI](SOURCE_PROJECTS.md) share `electron/source-client.ts` and a serial
Node worker. The renderer has no filesystem access. Electron verifies the editor frame and the
selected directory, stages authorized media through the bridge, and watches the project root.
The worker resolves relative modules, caches unchanged transforms and evaluates the graph in an
isolated QuickJS context or reads literal-only modules directly. The `.aster/project.json` snapshot
feeds the existing renderer and export queue.

The reducer shares immutable branches and copies each affected layer on first write. Gestures
preview against their initial state. A desktop history change schedules committed operations after 220 ms
of inactivity. Undo and redo can send just the changed compositions. Media and structural changes
that require the complete document use the persistence codec. Timeline changes never wait for
TypeScript compilation, file I/O or a round trip through the renderer.

The worker verifies source patches by recompiling, then records remaining changes as ID-based
overrides. Content revisions include asset metadata. During a concurrent merge the worker keeps
the editor's unmerged state until the editor installs the new build. This lets a queued undo
preserve unrelated changes on disk. External builds replace the live scene only after successful
validation and admission, while preserving the active composition, selection and time when possible.

## Edit → preview

1. The operation records touched layer IDs and indices while copying modified branches.
   Reordering invalidates the positions for that composition. The viewer combines writes back
   to the last **acknowledged** project, including sibling gesture samples and undo branches.
2. The first request admits the reachable document and its media into a private store.
   Subsequent local edits use `apply_changes` with complete changed layers and any new order.
   Changes to authorized sources, plugin identities, output configuration and edits without
   a common recorded ancestor go through full admission. An asset grant cannot travel in a delta.
3. Rust checks the base, validates the candidate and prepares affected text layouts before
   publishing a new generation. The device, fonts and unrelated layouts stay resident.
   A refused update leaves the previous generation usable. A terminated producer is retired
   so a later edit can open a fresh session. See the [wire contract](PRODUCTION_RENDER_CONTRACT.md#native-preview-ownership).
4. The editor displays completed frames in a WebGPU canvas. Metal and D3D12 share leased surfaces
   through IOSurface and NT handles. Vulkan on Linux returns bounded RGBA pixels. The editor
   releases each lease after use so a pooled surface cannot be overwritten while visible. Revision and generation checks drop stale replies.
5. For beauty playback and idle fills, the editor indexes completed frames by snapshot, composition,
   target, quality, plugin and font revisions, and rational frame address. A resident miss copies
   the authenticated video into a WebGPU texture and optionally blits it to the canvas. Hits skip
   native rendering. Smaller frames and overflow use packed RAM pixels. Both tiers share a single
   LRU, the timeline ranges and the frame-cache preference. A zero budget disables both.
   For targets of at least 1,048,576 pixels, whole textures can occupy up to one quarter of the GPU
   budget, capped at 512 MiB and leaving at least 384 MiB for native rendering. The reservation is
   subtracted before opening the producer. Device loss, replacement and disposal retire textures.
   A native GPU budget failure retries once with the reservation returned to the producer.

During a drag, a continuous text edit or a timeline scrub the viewer can present completed work
while the newest input replaces pending work. A gesture boundary or project switch invalidates
outstanding frames. The `capture` command returns native RGBA or PNG bytes without reading the
editor canvas. Once interaction settles, the viewer requests versioned selection transforms and
front-to-back picking geometry. The viewer checks composition, time, revision and generation
before installing them. Local projections provide immediate feedback during interaction.
The built-in agent and MCP request separate samples from Rust. Sampling neither claims
a viewer nor changes its resolution. Desktop builds exclude the development Web preview.

## Export

Enqueue captures the composition, project snapshot, rational range, resolution, AA and output
modules. Linked media is materialized as job-owned, content-addressed copies, so later edits or
source-file changes cannot alter a running job. `aster-render-cli export` evaluates and renders every
frame in Rust and publishes all outputs as one transaction:

- PNG still and PNG sequence: RGBA readback and encoding in Rust, streamed receipt journal.
- MP4 uses hardware H.264, FFmpeg mux and optional 48 kHz AAC. Windows submits NV12 to Media
  Foundation. On macOS, VideoToolbox receives BGRA IOSurfaces. The exporter reserves one to three
  surfaces according to clip length, encoder frame limit, aligned input bytes and packet batch
  budget. Each submitted frame owns its surface until its callback completes. The exporter
  publishes packets in input order, waits for the oldest when full and drains before committing.
  Cancellation invalidates the session before releasing outstanding surfaces.

Pause, cancel and restart semantics, budgets and persistence are in [Render queue](RENDER_QUEUE.md)
and [Production render contract](PRODUCTION_RENDER_CONTRACT.md).

## Crates

| Crate | Responsibility |
| --- | --- |
| `aster-types` | Shared project data and time-addressable property types |
| `aster-effect-api` | Time-sampled effect inputs and native effect definitions |
| `aster-standard-effects` | Effect kernels, opcode metadata and the post-process WGSL program |
| `aster-project` | Current schema validation, bundles, atomic persistence |
| `aster-eval` | Project evaluation: animation, expressions, scene geometry, effects, text animators, audio analysis; produces frame plans |
| `aster-render-ir` | Typed frame plans and resource descriptors with bounded validation |
| `aster-render` | Render graph, resource lifetimes and transient aliasing |
| `aster-renderer` | wgpu execution of frame plans, GPU caches, shared preview surfaces, NV12 conversion |
| `aster-shaders` | Embedded shared WGSL, manifest assembly and Naga validation |
| `aster-render-project` | Job sessions, text, SVG and PSD acquisition, frame preparation and export |
| `aster-media-native`, `aster-video` | Authorized media snapshots, image/EXR/video decode, frame selection caches |
| `aster-text` | Font discovery, HarfRust shaping, Skrifa/Zeno and DirectWrite rasterization, atlas caches |
| `aster-encode` | Hardware H.264 encoders |
| `aster-macos` | IOSurface, Mach-port and VideoToolbox bindings (objc2), plus the Electron addon |
| `aster-storage` | Atomic file and directory publication |
| `aster-plugin` | Plugin manifest, parameter, permission and capability validation |
| `aster-desktop-bridge` | Electron sidecar protocol, project I/O, plugin runtime |
| `aster-render-cli` | Native protocol and command adapters for preview, query, sample, freeze, export and comparison |
| `aster-render-compare` | CPU image comparison used by the golden suite |

## Frontend layout

| Directory | Responsibility |
| --- | --- |
| `authoring/` | TypeScript SDK, source compiler, overrides, round trips and worker filesystem operations |
| `src/core/project` | Documents, validation, persistence |
| `src/core/editing` | Operation contracts and application, source guards, property access |
| `src/core/animation`, `audio`, `media`, `scene`, `layers` | Time evaluation used by editor UI (inspector values, gizmos, graph editor) |
| `src/components` | Feature panels: project, timeline, graph editor, inspector, viewport, settings, shell |
| `src/workspace` | Dock layout tree, normalization and persistence |
| `src/renderer` | Native frame scheduling, presentation, replay and readback |
| `src/web-preview` | Standalone browser preview, excluded from desktop builds |
| `src/ai` | Command registry, normalizer and scripting API shared by the agent and MCP |
| `electron/` | Main process, preloads, preview broker and render queue |
| `src/effects/` | Registration, parameter editing, resources and user presets |
| `plugins/standard/` | Standard effect definitions, presets, Rust kernels and WGSL |
| `shaders/` | Shared host WGSL and manifest embedded by `aster-shaders` |

Tests stay beside the code they exercise; see the [test policy](../AGENTS.md#tests).

## Rendering model

- Linear HDR premultiplied color through compositing and effects; one sRGB transfer in the final
  pass, or Filmic tone mapping when selected.
- Precompositions render child-first into shared surfaces keyed by revision, composition and source
  time; cycles are rejected during evaluation.
- Effects keep the fixed operation ABI. Point operations share a draw. A warp or neighborhood
  filter that needs an earlier result starts a new draw. Consecutive layer styles share the
  unstyled silhouette. Each draw rebuilds only the required premultiplied blur and bright-pass
  mip levels. Draws alternate between the two existing GPU attachments, starting on the side
  that leaves the final image in the layer cache's output attachment.
- One lowered post-process module supplies both display targets and the layer pipeline variants.
  Each layer selects a variant by its complete set of opcodes. Both warp and pixel dispatch are
  pruned together. Parameter changes reuse the variant. New sets use the full shader once the
  configured variant budget is exhausted. A zero budget selects the full shader immediately.
- Depth of field, motion blur, shadows and auxiliary buffers (depth, normals, IDs, motion vectors)
  share the primary scene attachments. Debug views select a buffer but never change export requests.
- Output AA is FXAA or SSAA 2×/4× ([Anti-aliasing](ANTI_ALIASING.md)).
- Content-addressed GPU resources and caches share one configurable memory budget
  ([GPU scaling](GPU_SCALING.md)). Unsupported requests fail explicitly instead of degrading quality.

Rust selects [project and installed fonts](PROJECT_FORMAT.md#project-fonts), resolves grapheme
fallback and bidirectional runs, and shapes them with HarfRust. The rasterizer caches coverage,
color and stroke masks by font content, axes, size, subpixel position and paint parameters. The GPU
composites glyphs from an atlas, including animated shutter samples. The session retains up to 64
active static recipes for one document. SVG and Photoshop use the native
[media pipeline](MEDIA_IMPORT.md#runtime-and-performance).

Each process owns a lazy system font index and a bounded cache of selected font files. Directory
notifications and macOS font registration events advance a generation counter. A visible viewer
checks this counter every 1.5 seconds and on focus when a project has text or SVG. A change retires
stale preview frames and requests fresh layout at the current time. Export pins the resolved text
faces at admission. No desktop render or export starts a browser rasterization worker.

## Invariants

- Evaluation depends only on project state and time.
- UI code mutates projects only through operations; render code never mutates projects.
- Project writes use a temporary file and recoverable replacement; autosaves never overwrite saves.
- Exports read only immutable job snapshots and publish atomically.
- AI tools and plugins act through declared permissions and typed operations.
- Caches are derived state and never stored in the project.

## Related documents

[Source projects](SOURCE_PROJECTS.md) · [Project format](PROJECT_FORMAT.md) · [Plugins](PLUGINS.md) · [Media backends](MEDIA_BACKENDS.md) ·
[Automation](AUTOMATION.md) · [AI operations](AI_OPERATIONS.md) · [Pi agent](PI_AGENT_INTEGRATION.md) ·
[Desktop foundations](DESKTOP_FOUNDATIONS.md) · [Workspaces](WORKSPACES.md) · [Logging](LOGGING.md) ·
[Build](BUILD_AND_FEATURES.md)

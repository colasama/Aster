# Media Backends and GPU Interop Strategy

## Status and scope

This document distinguishes the current native production path from proposed platform extensions.
Rust evaluates and renders production preview and queued outputs. `aster-video` owns stream selection,
exact timestamps, color metadata, bounded caches, process-isolated FFprobe/software decode, and a
typed FFmpeg H.264/H.265 export backend.

The desktop exposes still PNG, PNG sequence and SDR H.264/AAC MP4 through native project workers.
PNG preserves RGBA in Rust. Video converts to BT.709 limited-range NV12 on the renderer GPU and
qualifies a Media Foundation hardware encoder on that adapter. Shared surfaces are used when
qualified; bounded native NV12 readback is the explicit alternative. Unsupported hardware fails
the job without selecting TS rendering or software video encoding. Native audio mixing derives its
PCM count from the same rational range and supplies bounded chunks to FFmpeg's AAC mux path.
Complete receipts and process shutdown precede atomic output publication. Bundled FFmpeg/FFprobe
retain checksum-pinned provenance and notices. HDR/10-bit delivery, alpha video and portable platform
surface import remain future work; the current decode path does not claim zero-copy.

The MVP keeps one project model and one rendering contract. Media backends are replaceable adapters;
codec, platform, and driver details must not leak into layer evaluation.

## Native still imports

`aster-media-native` decodes authorized PNG/JPEG snapshots through the existing packaged FFmpeg
backend. Source hash, job scope, SHA-256 and imported content identity must agree before decoding.
Encoded dimensions and source/pixel budgets are checked before launching the codec; subprocess
output, time and cancellation are bounded. The child reads immutable bytes through a pipe, never a
media path. Native imports preserve the browser's eight-bit associated-alpha precision boundary
before the renderer uploads straight sRGB samples into its content-addressed GPU cache.

Image sequences use the same bounded snapshot decoder. Each grant binds a source hash, job scope
and exact integer `sequence_frame` to an absolute path and SHA-256. The decoded bytes must also match
the member file identity in the frame descriptor; a source-wide still grant cannot authorize a
sequence member. No neighboring filename or floating-point frame clock is inferred. Batch rendering
retains GPU images across forward, held and backward requests. This process-decode-plus-upload path
does not claim GPU interop or zero-copy.

EXR snapshots use the already-linked Rust `exr` library and produce straight linear `rgba16float`
textures. Input files may contain one flat RGB layer with optional alpha, full-resolution floating
channels, matching zero-origin data/display windows and BT.709/sRGB primaries. Associated RGB is
unassociated before sampling; negative and HDR values remain linear. Deep/multipart data, unsupported
primaries and non-finite or half-float-overflowing samples reject explicitly. Header lengths and offset
tables are checked before decode; reads observe cancellation and timeout. Native authored-project
preview/export and diagnostic supplied-plan rendering share these media contracts. This does not
add HDR video delivery or change the shipped FFmpeg dependency.

## Native video snapshots

Native rendering accepts authorized SDR BT.709 H.264 4:2:0 in MP4/MOV with explicit
`--ffmpeg` and `--ffprobe` executables. Source SHA-256 and imported content identity are checked before
creating a private, seekable snapshot. FFprobe indexes ordered presentation timestamps and positive
durations; rational and binary-rational requests select an exact presentation interval without a
decimal seek or accumulated frame clock. Requested and uploaded times must identify the same frame.
The existing 0.1 ms producer bias is already part of the request and is never applied again.

For zero-origin H.264 with no reordered frames and an exact constant interval, FFmpeg can start
at a nearby sync sample. The seek is only a hint. Each output must match its indexed presentation
timestamp exactly, and a short window fails. Other streams, including variable frame rates and
B-frames, retain selection by presentation order from the beginning.

Centered bilinear chroma reconstruction through 4:4:4 matches the existing browser RGB upload
boundary. Receipts retain original color tags, source pixel format/chroma location, selected
frame index, timestamp and duration. This is process decode
plus CPU upload (`cpu_copy`), with no zero-copy claim. Untagged/HDR or other codec/color combinations
reject explicitly. Native file media may share root and recursive plans with supplied raster pixels,
including text shutter samples. Supplied file-media pixels are rejected in native mode, so a captured
video/image payload cannot replace authorized decoding. Source identities accept exact `sha256:` or
legacy `fnv64:` content identities in addition to the explicit grant's SHA-256.

Source bytes, decoder pixels, index output, subprocess time and cancellation are bounded. Decode
errors, inconsistent timestamps and out-of-duration requests publish no PNG; private snapshots are
removed when the operation ends. A native batch keeps immutable grants and a decoded-frame cache
for its lifetime. The full content-addressed frame identity keys reuse, including the source, sample,
format and extent. The default limits are 64 MiB of retained pixels and 256 entries; zero disables
retention, oversized frames bypass it, and least-recently-used entries are evicted before insertion.
Cancellation precedes cache lookup. Current grants are authenticated before private snapshot/index
reuse. A sequential window defaults to 64 MiB and 128 frames, whichever comes first.
This budget covers both current and prefetched frames (four of each at 1080p RGBA8). Seeks
outside the window replace it. Receipts expose hits, misses, decodes, evictions and retained bytes.
Native file admission and snapshot copies stream in bounded chunks instead of retaining complete
encoded videos. Platform hardware decode surfaces remain separate work.

## Required backend contract

Every decode or encode adapter must report a capability record before a job is accepted. Capability
probing is per adapter and GPU identity, cached only for the process lifetime, and repeated after device
loss or driver change. A successful library load is not proof that a codec/profile/format combination
works.

```text
MediaCapabilities
  backend, adapter_id, driver_version
  codec + profile + level + bit_depth + chroma
  maximum coded size, maximum references
  accepted/output pixel formats and color metadata
  decode, encode, alpha, B-frames, lossless, HDR flags
  external-memory handle types and row/modifier constraints
  synchronization handle types
  measured_interop: zero_copy | gpu_copy | cpu_copy | unsupported
```

Detection has three stages:

1. Enumerate the platform API and FFmpeg codec/hardware configurations without allocating a project
   resource.
2. Create a tiny real decoder/encoder session for the exact profile and requested pixel format.
3. When GPU interop is requested, import one decoded surface, synchronize it, sample it in the render
   device, and compare a checksum against a CPU reference. Only this stage may advertise `zero_copy`.

The selected path and rejection reason are exposed in diagnostics. Selection is deterministic:
validated same-device zero-copy, same-device GPU copy, hardware decode plus CPU upload, software
decode, then an actionable unsupported error. A failed fast path is quarantined for that process so a
frame is not retried through a broken driver on every evaluation.

## Pixel and color contract

Compressed media is decoded to one of these explicit surface classes:

| Surface class | Typical formats | Use |
| --- | --- | --- |
| 8-bit YUV | NV12, `yuv420p` | SDR H.264/H.265 decode and encode |
| 10-bit YUV | P010, `p010le` | HDR/H.265 and high-quality intermediate input |
| 4:4:4 YUV | `yuv444p10le`, `yuv444p12le` | ProRes 4444 and chroma-preserving export |
| Packed RGB(A) | BGRA8, RGBA8 | compatibility and alpha interchange |
| Linear working | RGBA16F | Aster compositing and effects |

Plane stride, visible crop, chroma siting, range, primaries, transfer, and matrix coefficients are
mandatory frame metadata. Coded size must never be treated as visible size. Unspecified metadata uses
a documented container/codec heuristic and emits a diagnostic; it is never silently relabelled as
sRGB.

YUV surfaces are sampled by a conversion pass into premultiplied linear RGBA16F. The pass applies
range expansion, chroma reconstruction, YUV matrix, transfer decoding, and working-space conversion
in that order. Alpha is converted to linear coverage and premultiplied exactly once. CPU fallback must
match the GPU reference within the color-management test tolerances.

## Alpha video

H.264 has no portable alpha channel. Ordinary H.265/HEVC delivery also has no interoperable alpha
contract; vendor-specific auxiliary-alpha media must be capability-gated and must not become the
project interchange format.

The supported design should be:

- ProRes 4444/4444 XQ in MOV when the selected decoder reports an alpha plane or packed alpha and a
  conformance fixture proves preservation.
- Image sequences (PNG initially, EXR after its separate format work) as the lossless universal
  fallback.
- A paired color stream and grayscale alpha stream as an explicit Aster import representation. Both
  streams share a rational timeline, and a missing alpha frame follows the same deterministic frame
  hold policy as color.
- VP9/WebM alpha only behind fixture-based demuxer/decoder capability detection; ecosystem support is
  not uniform enough for a baseline guarantee.

Straight versus premultiplied input is an import option recorded in project state. The decoder adapter
returns straight alpha unless the source contract explicitly says otherwise; the conversion pass owns
premultiplication. Alpha conformance includes transparent pixels with non-zero RGB to catch halos and
double-premultiplication.

## Export codec strategy

The table below is the cross-platform roadmap. Current Windows production H.264 requires the
qualified native hardware path above; H.265, ProRes and software encoder fallback are not enabled by
this roadmap. PNG sequences restart through a fresh atomic job, not an in-place partial append.

| Target | Baseline path | Hardware path | Policy |
| --- | --- | --- | --- |
| H.264 | FFmpeg LGPL-compatible native encoder when available; otherwise a separately distributed, legally reviewed software encoder | D3D11/D3D12, VideoToolbox, VAAPI | 8-bit 4:2:0 SDR delivery; no alpha |
| H.265 | Optional, capability- and distribution-gated | D3D11/D3D12, VideoToolbox, VAAPI | 8/10-bit; warn about playback and patent/licensing constraints |
| ProRes | Platform-neutral FFmpeg encoder only after conformance and legal review | VideoToolbox where the exact profile is exposed | MOV; Proxy/LT/422/HQ and 4444 profiles are separate capabilities |
| PNG sequence | Existing lossless fallback | GPU render plus CPU PNG writer | Supports alpha; resumable by frame |

Encoder choice must never change timeline sampling. The renderer produces exact presentation
timestamps and bounded RGBA16F frames; a conversion stage produces the encoder's requested NV12,
P010, 4:4:4, or BGRA surfaces. Rate control mode, bitrate/quality, GOP, B-frame count, profile, level,
pixel format, color tags, and codec implementation are written into the export report.

H.264 and H.265 output are product capabilities only after muxing, audio synchronization, cancellation,
and conformance gates pass. Merely constructing an FFmpeg command is not implementation. A future
software fallback requires its own explicit capability and distribution approval. Differences in
rate control or bitstream never replace decoded visual conformance.

## Background export architecture

Background export runs in a dedicated worker process, not a renderer thread or the UI process. The UI
creates an immutable project snapshot and resolves asset identities. Electron prepares authenticated
project/request files and launches a native worker with bounded JSON control/progress lines.
The worker validates inputs and paths again, creates its own GPU
device and media sessions, and reports structured progress, diagnostics, and heartbeats.

The job has bounded queues between evaluation, GPU rendering/readback or interop, encode, mux, and disk
write. Backpressure propagates to rendering; frames are never accumulated without a byte budget. A
cancellation token stops new submissions, drains or aborts platform sessions, removes temporary
outputs, and leaves source assets untouched. The final container is published by atomic replacement
only after encoder flush, mux trailer, file sync, and validation succeed.

Jobs record project/content hash, Aster build, backend capability snapshot, adapter/driver, export
settings, completed frame, and errors. Current interrupted PNG jobs restart a complete transaction
from their immutable snapshot; they do not resume from a partially published sequence.
Inter-frame video starts a new temporary encode after interruption; appending to a partial MP4/MOV is
not treated as safe resume. Failed export workers leave unpublished output and require an explicit
queue retry. Preview owns its separate device-loss recovery. Concurrent background GPU work uses
explicit memory and in-flight-frame budgets; no renderer fallback changes a job's output contract.

## Platform decode and encode paths

### Windows

- DXVA2/D3D9 surfaces are a decode compatibility path, not the preferred interop architecture. They
  normally require a copy or legacy shared-surface bridge before a modern render device can sample.
- D3D11 Video/D3D11VA is the MVP native target because decoder availability is broad and FFmpeg can
  expose D3D11 hardware frames. Keep decode and render on the same adapter LUID.
- D3D12 Video is an optional newer path. It requires explicit resource states, queue ownership, and
  fence values; API presence alone is not a reason to prefer it over a validated D3D11 path.
- D3D11-to-D3D12 sharing requires shareable resources, compatible formats, and keyed-mutex/fence
  discipline appropriate to the bridge. Never sample a decoder-owned surface before its completion
  primitive, and do not return it to the decoder pool before render consumption completes.
- Hardware encode probes the exact vendor driver capability for codec/profile/pixel format. Windows
  edition codec packs are not assumed to be installed.

The long-term low-copy renderer needs a native wgpu integration that can safely import or copy external
D3D resources. Until that integration is validated against the active wgpu backend, the truthful label
is hardware decode plus CPU upload, not zero-copy.

### macOS

VideoToolbox creates decompression/compression sessions with an explicit pixel-buffer pool. Prefer
IOSurface-backed `CVPixelBuffer` in NV12/P010/BGRA as supported by the exact codec/profile. Metal
imports the planes through `CVMetalTextureCache`; the YUV conversion pass samples plane textures.
Lifetime ownership retains the pixel buffer until the Metal command buffer completes.

Synchronization is command-buffer ordered when decode completion has delivered the pixel buffer.
Cross-process background export uses IOSurface identities only with an explicit ownership protocol;
otherwise decoding and rendering remain in the worker. VideoToolbox may expose ProRes encode/decode on
some hardware and OS versions, so profile support is probed, never inferred from the platform name.

### Linux

VAAPI capabilities are queried per DRM render node and exact profile/entry point. Prefer DRM PRIME
export to DMA-BUF with reported fourcc, plane offsets/strides, and modifiers. The render adapter and
VA display must resolve to the same DRM device. Unsupported modifiers trigger a VAAPI GPU copy or
software transfer rather than guessing a linear layout.

DMA-BUF ownership includes explicit sync-file fences when the driver stack exposes them; implicit sync
is accepted only on a tested path and recorded in diagnostics. The consumer must finish before the
surface returns to the VA pool. Headless export must not depend on an X11 display. VAAPI encode is a
separate entry-point capability from decode.

## GPU interop matrix

`Zero-copy` below means that compressed decode output remains in GPU memory and is sampled without a
full-frame CPU round trip. A GPU color-conversion pass still counts as zero-copy. All cells require the
runtime checksum probe described above.

| Decode surface | Preferred render bridge | Synchronization | Expected tier | Required fallback |
| --- | --- | --- | --- | --- |
| D3D11 NV12/P010 | native D3D11 plane SRV or validated shared-resource bridge | decoder completion plus keyed mutex/fence; render completion before recycle | zero-copy or GPU copy | staged CPU planes |
| D3D12 NV12/P010 | native/shared D3D12 resource | state transition and shared fence value | zero-copy | D3D11VA, then CPU |
| DXVA2 surface | legacy D3D9/D3D11 bridge | legacy surface ownership | GPU copy at best | D3D11VA or CPU |
| IOSurface `CVPixelBuffer` | `CVMetalTextureCache` plane textures | decode callback plus Metal command-buffer lifetime | zero-copy | `CVPixelBuffer` CPU planes |
| VAAPI DMA-BUF | native Vulkan/EGL DMA-BUF import with modifier | explicit sync file where available | zero-copy or GPU copy | VA transfer to CPU |
| FFmpeg software frame | staging buffer/texture upload | queue ordering | CPU copy | unsupported only if allocation bounds fail |

Interop is disabled if adapter identity differs, handle import is unsupported, the format/modifier is
not sampleable, synchronization cannot be proven, protected content is present, or validation pixels
do not match. No platform backend may reach into wgpu internals without a pinned, reviewed integration
layer and device-loss tests.

## Packaging, patents, and licensing

The desktop artifact workflow produces an explicitly labeled `gpl-preview` media payload because
the existing software export fallback uses `libx264`. Its pinned downloads, manifests, and upstream
notices are described in `BUILD_AND_FEATURES.md`. The packaged tools must pass a real H.264/AAC encode
and FFprobe check; macOS arm64 also checks the app signature and system-only dylib dependencies, while
macOS x64 ships checksums without runtime verification. These
preview artifacts do not satisfy the stable distribution or legal review gates below.

Aster's distributed FFmpeg configuration must be reproducible and publish its configuration, component
licenses, and source-offer obligations. The default distributable build stays on the LGPL side: dynamic
linking where required, no accidental GPL-only filters/libraries, and no nonfree configuration. Enabling
`libx264`, `libx265`, or other GPL components changes distribution obligations and therefore requires a
separate build flavor and legal approval; runtime discovery of a user-installed encoder is also
reported explicitly.

Codec patent pools, royalty terms, geographic differences, app-store rules, and trademark/profile
naming are product/legal decisions independent of open-source library licenses. H.264, H.265/HEVC,
AAC, and ProRes distribution must pass a release legal review. Platform frameworks reduce integration
work but do not by themselves grant every distribution or content right. CI artifacts must identify
the encoder actually used and must never silently switch a release build to a legally different codec.

## Test and release gates

The experimental supplied-frame renderer also decodes authenticated inline normal textures.
PNG uses the existing bounded FFmpeg pipe decoder; WebP uses `image-webp` 0.2.4, a pure Rust
MIT/Apache-2.0 dependency. Both produce separately hashed linear RGBA8 pixels and retain decoded
generations in a bounded session cache before GPU upload. Source payloads are limited to 64 MiB,
decoded output to 64 MiB, and texture dimensions to 4096; callers can lower these limits.
Windows JPEG normal maps use the built-in Microsoft WIC decoder through an in-memory stream
and straight RGBA conversion, without a color transform. Other platforms reject JPEG normals;
animated WebP decodes its first subframe onto a transparent canvas, ignoring the animation
background hint as the browser does. Canvas offsets and all nested bitstream extents are checked
before decoding. This adapter receives registry bytes, has no source-path grants, and changes neither
the distributed FFmpeg build nor production preview/export routing.

A backend or export target is enabled only when all applicable gates pass:

1. **Capability fixtures:** positive and negative profiles, 8/10-bit, 4:2:0/4:4:4, odd visible crops,
   maximum advertised dimensions, missing hardware, different-adapter rejection, and device loss.
2. **Timestamp conformance:** CFR and VFR files with B-frames, negative/start offsets, seeks, frame
   holds, and exact first/last presentation timestamps against rational references.
3. **Color conformance:** limited/full range, BT.709, BT.2020 PQ/HLG, chroma siting, HDR metadata, and
   GPU-versus-CPU conversion tolerances. Metadata round-trips through the output container.
4. **Alpha conformance:** opaque/translucent/zero-alpha pixels with non-zero RGB, straight and
   premultiplied sources, ProRes 4444 and paired-alpha fixtures, seek/cache behavior, and halo tests.
5. **Interop correctness:** runtime pattern checksum, adapter mismatch, unsupported modifier, fence
   ordering under a saturated surface pool, surface lifetime, cancellation, and device reset.
6. **Encode conformance:** decode exported media with an independent decoder; verify frame count,
   timestamps, duration, dimensions, pixel format, color tags, keyframe behavior, audio sync, and
   bounded perceptual error. Alpha is bit-exact or tolerance-gated as appropriate.
7. **Reliability:** 10,000-frame soak, repeated seek, bounded RAM/VRAM/cache, background worker crash,
   cancellation at every pipeline stage, disk-full handling, atomic publication, and no orphan process.
8. **Performance:** report decode, interop/conversion, render, encode, and mux median/p95/p99 separately.
   A zero-copy claim additionally requires no frame-sized host read/write in GPU capture or telemetry.
9. **Distribution:** automated FFmpeg configuration/license inventory plus a signed legal checklist for
   every shipping platform and codec flavor.

Golden fixtures must be small, redistributable, generated from documented sources, and accompanied by
expected probe metadata and pixel hashes. Driver-specific failures are kept as regression fixtures,
not broad vendor blacklists. Performance observations are reported, never encoded as flaky wall-clock
unit-test thresholds.

## Implementation sequence

1. Add an FFmpeg probe/software-decode adapter behind the `aster-video` contract and preserve exact
   timestamps and color metadata.
2. Add the background worker protocol and software H.264/PNG pipeline with cancellation and atomic
   publication before hardware optimization.
3. Implement D3D11VA, VideoToolbox, and VAAPI adapters with CPU-transfer fallbacks and diagnostics.
4. Add native external-surface interop one platform at a time, guarded by runtime conformance probes.
5. Add hardware encoders as optional adapters; compare their decoded output to the software reference.
6. Enable H.265 and ProRes only after capability, conformance, packaging, and legal gates pass.

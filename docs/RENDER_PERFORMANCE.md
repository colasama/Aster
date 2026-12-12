# Render and preview performance study

**Decision.** Prioritize bounded GPU replay for repeated preview frames and asynchronous
VideoToolbox input for export. The prototype accelerated 1080p cache replay by 5.48–6.17×
across the three scene medians. No measured path demonstrated 100× end-to-end speedup.

## Interactive editing

Measure edits separately from steady playback. Start a fresh desktop profile with the release CLI,
open Iris at 1920×1080 with AA off and leave the playhead at zero. Toggle the ASTER layer twelve
times while the second text layer stays visible. Record input, snapshot replacement, native
preparation, presentation submission and GPU completion. Drag the layer and scrub the ruler with
73 moves over about 1.2 seconds each. Count distinct foreground frames during the gesture and
record release to final presentation separately. Replay the initial, hidden and final snapshots
independently with `render-project` and compare packed RGBA after channel normalization.

On an Apple M1 Pro with a 1440×900 isolated Electron window, the native renderer with repeated
WGSL validation took 102.6 ms median from toggle to GPU completion. Sharing the validated catalog
reduced this to 22.0 ms median and 34.2 ms p95 in one run. Snapshot replacement took 0.8 ms median.
Both drags produced 71 distinct intermediate frames. The final layer and ruler frames completed
14.4 ms and 20.3 ms after release, respectively. All four pixel comparisons matched. These are
local measurements, excluding physical display scanout and initial shader compilation.

## Incremental editing and independent rendering

Run `pnpm build`, `pnpm -s aster build examples/iris` and
`node scripts/performance/scene-edits.mjs` on a machine with a supported GPU.
Use the release binaries from the same checkout. The benchmark records the executable and
input digests, alternating between ASTER and ASTRA at time zero with AA off. It adds hidden
layers to isolate document size from visible drawing complexity. For each size it warms up
five edits and measures 120. It checks both final states against separate full admissions
using geometry, visibility, picking and packed RGBA.

Apple M1 Pro, Metal, Node 22.23.4, 1920 × 1080. Each column reports p50 / p95 / maximum
in milliseconds. Both clocks start immediately before the project session commits the edit.

| Layers | Rust acknowledgment | Native frame received |
| ---: | ---: | ---: |
| 8 | 0.389 / 0.568 / 1.424 | 3.645 / 4.863 / 5.773 |
| 1,024 | 0.359 / 0.521 / 0.671 | 3.483 / 4.483 / 4.922 |
| 2,048 | 0.428 / 0.564 / 0.649 | 3.926 / 4.828 / 5.307 |

Each change carried 1,601 bytes and all three runs reached revision 125 without reopening.
For context, the earlier serialization and full replacement benchmark at 1,024 and 2,048
layers took 37.81 and 73.32 ms p95 before drawing. Its timer started at snapshot preparation.
Neither benchmark includes React, desktop presentation or physical scanout.

The desktop sequence above with 100 clicks measured 13.4 / 17.6 / 22.8 ms to GPU completion.
There were no full admissions after opening, no non-increasing revisions and the last visible
revision was 100. An earlier 100-click run measured 15.2 / 20.3 / 118.1 ms. Keep the maximum
when comparing runs. Dragging and scrubbing each produced 72 distinct frames, with final
presentation 11.1 and 16.6 ms after release. A separate fixed-time desktop sequence entered
Chinese, Japanese, Hebrew, Arabic and emoji, cancelled and committed drafts. It used one
initial admission. All ten captured frames matched independent native renders exactly.

For CLI timing, alternate six fresh processes per path. Compare `aster render --at 0` including
source compilation and output publication with a separate build and direct native export.
The public command took 715.9 ms on the first run and 714.1 ms median on the next five,
down from 1,681.5 ms in the hidden editor. Direct build and export took 688.8 ms median.
All twelve outputs had the same RGBA digest. The first run does not imply a cold OS cache.

## Native frame stages and video decoding

Run `node scripts/performance/native-stages.mjs` after the same build. This bypasses viewport
caches and records preparation, GPU submission, transfer, receipt, release and encoding.
For 120 full-size Iris frames, median planning took 0.312 ms, registry work 0.004 ms, plan
encoding 0.019 ms, validation 0.030 ms, render submission 0.523 ms and sharing 5.913 ms.
Sharing includes waiting for GPU completion. Native render and share p95 was 7.554 ms at
1080p, 3.525 ms at 540p and 7.563 ms over 1,800 full-size samples. The 1080p lens blur and
particle mesh cases measured 5.835 and 2.195 ms p95. These measurements support retaining
the process boundary. Measure GPU completion and transfer separately before replacing it.

Use `--compare-video` to replay the same 120-frame 1080p H.264 export at two decoder window
sizes and compare eight sampled RGBA hashes. The following runs used the same machine.
Background load varied between builds. Compare window sizes within a build first.

| Build | Window per decoder | Native p50 / mean / p95 (ms) |
| --- | ---: | ---: |
| Original | 16 MiB | 96.94 / 318.57 / 1,017.50 |
| Original | 64 MiB | 67.73 / 115.33 / 433.70 |
| ARM SHA-256 | 64 MiB | 17.73 / 108.39 / 592.66 |
| Verified seek | 16 MiB | 18.88 / 93.45 / 245.57 |
| Verified seek | 64 MiB | 17.10 / 43.33 / 170.78 |

The larger window costs up to 48 MiB more per decoder. Seek starts near a sync sample only
for eligible constant-rate, zero-origin H.264 without B-frames. Verify each timestamp and
retain sequential decoding for other streams. A separate reverse-window check matched all
494 reference frames across six clips, including variable rates, offsets and B-frames.
Video tail latency still exceeds the 60 Hz frame budget.

## Isolating a bundled effect

Use identical input pixels, parameters, time, target format and resolution for each revision.
Record a single layer through the production pipeline, including its required pyramid draws.
Measure preparation separately from steady-state work. A fresh variant slot per effect measures
an isolated kernel. Repeat with the full shader and compare linear RGBA readbacks to test the
fallback. A mixed project can exhaust its variant budget and can require additional draws for
dependent effects. Measure those projects separately using the end-to-end commands below.

When both timestamp features are unavailable, warm up three frames, then time submission through
device completion for four encoded draws of the whole layer and divide by four. Collect 17 batches
per round in four shuffled rounds, reversing the revision order in alternate rounds. Report the
median and 95th percentile of the 68 batch means and the old median divided by the new median.
This interval includes queue and wait overhead. It excludes CPU encoding, compilation, uploads,
readback and export. Keep the order and individual samples with the results. Check the activation
of neutral defaults and disclose any non-default inputs. Compare alpha boundaries, fine detail,
HDR highlights and colored regions as well as elapsed time.

## Reproduce

Run from the repository root with the packaged FFmpeg and FFprobe under `build/ffmpeg`.
Use the same machine, power mode, build and foreground workload. Avoid concurrent builds.
The benchmark requires shared GPU surfaces and a hardware H.264 encoder.

```sh
pnpm build
pnpm --silent bench:render --runs 3 > render-1080.jsonl
pnpm --silent bench:render --only effect-bloom --height 540 --runs 3 > bloom-540.jsonl
```

Each line contains a complete trial with adapter, transport, output size, frame count,
timings in milliseconds, clock coverage and allocated pixel bytes. The runner stages a
private Electron profile and an MP4 in a temporary directory and deletes them on exit.
It never updates Golden references. Use `--only` with comma-separated Golden case IDs.

### What the clocks measure

- **Export** uses the production CLI to encode the entire two-second clip at 20 Mbps without
  audio. Four diagnostic frames warm the GPU. The native timer includes encoder setup,
  rendering, draining and mux completion. Process wall time also includes launch and warm-up.
  FFprobe checks decoded frame count, H.264, dimensions and duration outside both timers.
- **Preview** uses the production native client, shared texture broker, preload and WebGPU
  canvas in a hidden, sandboxed Electron window. After four warm-up presentations, each mode
  runs for six seconds at source rate. The monotonic clock skips overdue frame addresses.
  Coverage counts completed slots across all three loops, so repeatedly displaying a held
  frame cannot raise the score. A late completion can still count toward coverage.
- **Uncached** requests every reached address from the producer. **Cached** starts with an
  empty production RAM cache, captures misses and replays hits. The order alternates by trial.
  Latency includes IPC and waits for the producer lease to drain or the cached upload to
  complete. Completion intervals also include source pacing. The experiment excludes React,
  audio clock scheduling, physical scanout, user edits and external footage.
- **Replay experiment** retains the first 12 captured frames on the GPU and checks every
  copied canvas pixel against its RAM source before timing. Ten rounds alternate the two
  paths on the same addresses. Both await queue completion after every frame. The isolated
  experiment has no frame pacing. Uploading the hot set is timed separately. The prototype
  runs only in this benchmark and adds no allocations to the editor.

## 1080p results

Measured 2026-12-12 on an Apple M1 Pro, macOS 27.2.1, Metal, Electron 43.5.0,
VideoToolbox H.264 via IOSurface, release application at `dbeb209`. Sources are the
320×180 Golden compositions rendered at 1920×1080. Each number is the median of three
trial statistics unless shown as a range. Durations are milliseconds. Stage clocks
measure host wall time and are independently aggregated.

| Source | Frames | Process wall | Native export | Export fps | Preparation/frame | Submit/frame | Output wait/frame | Encoder/frame |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| minimal-golden | 120 | 1749 | 1462 | 82.1 | 0.23 | 0.26 | 2.63 | 8.15 |
| effect-bloom | 60 | 1307 | 929 | 64.6 | 0.90 | 0.81 | 3.97 | 8.20 |
| scene-cloners | 60 | 1048 | 778 | 77.1 | 0.65 | 0.29 | 2.09 | 8.21 |

Output completion plus encoder submission accounted for 79–89% of native export time.
The latter alone took 53–67%. Eliminating just that cost while holding the remaining
time fixed would give 2.1–3.0×. The encoder clock includes a synchronous drain.
The output clock includes rendering still in flight, so a faster texture copy cannot
claim all that time.

| Source | Source fps | Uncached P50 / P95 | Cached P50 / P95 | Completion interval P95, off / on | Slot coverage, off / on | Late slots, off / on |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| minimal-golden | 60 | 5.9 / 17.8 | 5.4 / 11.0 | 25.1 / 20.0 | 99.72% / 100% | 35 / 3 |
| effect-bloom | 30 | 11.2 / 14.0 | 7.2 / 15.4 | 38.7 / 37.5 | 100% / 100% | 0 / 0 |
| scene-cloners | 30 | 8.2 / 11.8 | 8.5 / 14.0 | 37.9 / 37.2 | 100% / 100% | 0 / 0 |

The RAM cache helped the 60 Hz case but increased P95 on both 30 Hz clips. The first
loop pays readback costs. For Bloom, cached misses averaged 13.83 ms and hits 6.78 ms.
Uncached Bloom averaged 11.23 ms with 2.71 ms preparation, 1.29 ms submission and
3.18 ms sharing. Time outside the native producer averaged 3.50 ms. Native startup
alone took 221–226 ms across scenes. Keep same-size sessions alive across edits.
Trial variation matters. Uncached Bloom P95 ranged from 13.5 to 27.5 ms.

| Replay input | RAM upload mean | GPU copy mean | Paired speedup | Speedup range | Populate 12 textures |
| --- | ---: | ---: | ---: | ---: | ---: |
| minimal-golden | 5.08 | 0.82 | 6.17× | 4.10–6.25× | 62.8 |
| effect-bloom | 5.19 | 0.95 | 5.48× | 2.90–5.83× | 67.1 |
| scene-cloners | 4.96 | 0.88 | 5.60× | 5.57–6.85× | 68.3 |

The 12 textures contain 94.92 MiB before allocator overhead. All replay pixel checks
passed. The initial RAM upload pays back after roughly 15–17 total replays at the
measured per-trial savings. The paired ratio divides means within a trial before
taking its median. These ratios apply only to replay. A new frame still needs evaluation,
rendering and transfer.

### Resolution sensitivity

A separate three-trial Bloom run at 960×540 reached a median 71.2 export fps
(range 57.3–96.6). Encoder time fell from 8.20 to 4.73 ms/frame. Uncached preview P95
ranged from 8.2 to 31.4 ms, and GPU replay was 0.91–1.11× the speed of RAM upload.
These runs took place after the 1080p series. The large variation and different run
order preclude attributing the latency change to resolution alone. Keep a small-frame
control and interleave sizes before choosing a cache cutoff. Reduced resolution changes
quality and cannot count as a same-output speedup.

## The 100× budget

At the measured throughput, a 100× export would have **122–155 microseconds per frame**
including amortized setup, encoding and mux. Current encoding alone consumes over 8 ms.
For uncached preview, cutting mean request latency by 100× would allow **78–112
microseconds**. The fastest median GPU replay here still takes 820 microseconds.
Source-paced playback already reaches nearly all requested slots, so use request latency,
late slots and coverage for this target. A 100× increase in display FPS is not a meaningful
objective for 30 or 60 fps sources.

For fraction `h` of work replaced by reuse and residual cost ratio `r`, the best possible
time ratio is `(1 − h) + h × r` before cache management. Even zero-cost reuse needs to
eliminate at least 99% of original time. A credible 100× experiment would isolate a costly,
unchanged subtree taking at least 99% of a frame and measure both skipped computation and
the remaining full-frame work. None of these three fixtures meets that condition.

### A falsifiable 100× experiment

Select an expensive 1080p composition with a static background, deep effects and a small
animated foreground. Compare the same absolute frame addresses before and after retaining
only the background. As a screening criterion, a 0.82–0.95 ms hot replay would require
an 82–95 ms original frame for 100× even before foreground work. At the observed serial
encoder cost, export would require an original frame around 820 ms or slower for that
same gain if encoding stays unchanged.

Include cold fill in the result. For a cached address requested `N` times, initial cost
`C` and hit cost `H`, the maximum gain over recomputing it every time is
`N × C / (C + (N − 1) × H)`. With a 200 ms baseline and 1 ms hits, 199 uses are
needed to reach 100×. This is a budget calculation. The measured fixtures do not
establish that a production clip will have that reuse. Include a changing-background
control and count all invalidations. Require equal pixels, output frame count, timing
and quality before publishing a ratio.

## What to implement first

1. **Keep recent preview frames on the GPU.** In
   [NativePreviewCanvas](../src/renderer/native-project/preview-canvas.ts), a cacheable miss
   currently maps a readback buffer and copies rows into RAM. A hit calls `writeTexture`
   and waits for the queue. Copy directly into a bounded texture ring during presentation
   and promote only repeated addresses. Key by the existing scope, time, format and extent.
   Charge all textures to the GPU budget, retire them after completion and invalidate on
   edits, asset generations, size changes and device loss. Compare cold scrubbing, a hot
   loop and a loop larger than the budget. Check frame identity after rapid edits and
   reject changes that worsen P95 on misses.
2. **Overlap export stages.** [The macOS exporter](../crates/aster-render-project/src/export.rs)
   reserves one shared surface. [VideoToolbox](../crates/aster-macos/src/encoder.rs) calls
   `complete_frames` on each push and the callback owns one packet slot. Prototype two,
   then three leased surfaces with a bounded callback queue. Retain each surface until
   its encoder callback, publish by frame index, apply backpressure and drain at the end.
   Verify cancellation, shutdown, memory limits, fractional frame timing, frame count and
   audio alignment before changing defaults. Keep the existing one-slot path as the control.
3. **Measure synchronization before changing it.** The [shared output](../crates/aster-renderer/src/shared_preview_output.rs)
   submits a texture copy then waits for the GPU. This time includes outstanding rendering.
   The [broker](../electron/native-preview-broker.ts) waits for consumer release before
   completing each request. Trace GPU timestamps separately and evaluate direct output into
   the leased surface where the format and usage allow it. Preserve the producer completion
   fence and consumer lifetime. Bound the queue and discard superseded requests before submission.
4. **Target 100× only where work can be skipped.** Profile long, expensive repeated subtrees
   and local edits on large compositions. Measure the portion of total time invalidated by
   a change. Reuse time-independent GPU results across revisions only with matching inputs,
   masks, sampling halos and color settings. A full-frame temporal effect or changed camera
   can invalidate that assumption. Compare with a fresh render at the same address and
   quality, including reverse seeks. Report a stage gain separately from total job speed.

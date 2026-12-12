# Render and preview performance study

The editor now caches eligible preview frames directly in WebGPU textures. The macOS
exporter overlaps rendering and hardware encoding with a bounded IOSurface queue.
The 100× goal remains open.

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
pnpm --silent bench:render --only effect-bloom --memory-mb 512 > bloom-limited.jsonl
pnpm --silent bench:render --only effect-bloom --height 540 > bloom-540.jsonl
pnpm --silent bench:render --compare-slots --runs 3 > videotoolbox.jsonl
```

Each line contains a complete trial with adapter, transport, output size, frame count and
timings in milliseconds. Preview trials also report clock coverage and allocated pixel bytes. The runner stages a
private Electron profile and an MP4 in a temporary directory and deletes them on exit.
It never updates Golden references. Use `--only` with comma-separated Golden case IDs.

### What the clocks measure

- **Export** uses the production CLI to encode the entire two-second clip at 20 Mbps without
  audio. Four diagnostic frames warm the GPU. The native timer includes encoder setup,
  rendering, draining and mux completion. Process wall time also includes launch and warm-up.
  FFprobe checks decoded frame count, H.264, dimensions and duration outside both timers.
  On macOS, `--compare-slots` skips preview and rotates the encoder depth through one, two and
  three per scene and trial. The runner checks lease retirement and peak occupancy. Depth one
  reproduces the original drain-after-each-frame behavior using the same binary.
- **Preview** uses the production native client, shared texture broker, preload and WebGPU
  canvas in a hidden, sandboxed Electron window. After four warm-up presentations, each mode
  runs for six seconds at source rate. The monotonic clock skips overdue frame addresses.
  Coverage counts completed slots across all three loops, so repeatedly displaying a held
  frame cannot raise the score. A late completion can still count toward coverage.
- **Uncached** requests every reached address from the producer. **Cached** starts with an
  empty RAM cache. **Resident** starts with an empty two-tier cache. All three rotate by trial.
  The production cache and presentation code run under one producer with a fixed 512 MiB
  native budget. `--memory-mb` sets the input to the editor's texture reservation policy
  (default 2048 MiB). The editor deducts the reservation from its native allocation. Here the
  producer stays fixed to isolate presentation cost. Timings include IPC and lease retirement
  or GPU completion on a hit. They exclude React, audio scheduling, scanout and user edits.
- **Replay** captures the same 12 addresses again directly into GPU textures, alternating
  visible and idle fills. Each resulting canvas pixel is checked against the RAM capture.
  Ten unpaced rounds alternate upload and blit with queue completion on each frame. The
  separate population timer includes the native renders. After timing, the runner checks
  budget eviction, device retirement and rejection of a stale capture.

## Implementation measurements

Measured on 2026-12-12 on the same M1 Pro as the original study. Each row uses the median
of three trials at 1920×1080. All durations are milliseconds. The encoder comparison uses
one release binary, identical settings and the same source frames. Speedups divide the
one-slot median by the three-slot median.

| Source | Native, 1 slot | 2 slots | 3 slots | Native speedup | Process wall, 1 → 3 | Wall speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| minimal-golden | 1530 | 1142 | 1008 | 1.52× | 1803 → 1288 | 1.40× |
| effect-bloom | 931 | 676 | 571 | 1.63× | 1309 → 943 | 1.39× |
| scene-cloners | 789 | 632 | 568 | 1.39× | 1069 → 842 | 1.27× |

All 27 exports reached their requested peak and retired every submitted lease. Time spent
inside the submit call fell from 8.27–8.46 to 3.47–4.94 ms/frame. Submission overlaps
GPU work. The submit timer measures how long the producer blocks. The native
and process timers include the final drain. The default uses at most three slots. Set
`--max-encoder-inflight-frames 1` to limit input surface memory or repeat the control.

In a separate one-slot versus three-slot comparison, FFmpeg decoded all 240 frame pairs
across the three clips. Every corresponding frame hash matched (`-f framemd5`). A five-frame
3840×2160 Bloom export also drained at both depths. A 13-frame clip with a generated tone
at 30000/1001 fps produced 433.767 ms of video and 426.667 ms of AAC. The 7.1 ms duration
difference is below one AAC frame. Cancelling a paused export left no published MP4.

Preview uses a 2048 MiB policy input. The comparison includes cold fills, hits and overflow.
Each speedup is the median of the three paired ratios of trial means, so it may differ
from the ratio of the two median means in the table. Replay isolates the 12-frame hot set.

| Source | Uncached mean | RAM mean / P95 | Two-tier mean / P95 | RAM → two-tier | Hot replay RAM → GPU | Replay speedup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| minimal-golden | 7.65 | 6.24 / 9.6 | 5.40 / 10.9 | 1.17× | 4.99 → 0.83 | 6.00× |
| effect-bloom | 11.16 | 9.50 / 15.2 | 5.80 / 12.9 | 1.60× | 4.99 → 0.77 | 6.42× |
| scene-cloners | 8.47 | 8.98 / 14.3 | 5.28 / 10.6 | 1.70× | 5.09 → 0.84 | 5.86× |

All nine two-tier trials completed every slot on time. Each replay matched the RAM
reference pixel for pixel. The 60 fps clip held 64 of 120 frames on the GPU. Its overall
P95 increased by 1.3 ms relative to RAM, even as its miss P95 fell from 14.1 to 12.1 ms
and median late count fell from four to zero. Both 30 fps clips fit all 60 frames.
At 960×540 the policy admitted zero textures. In one Bloom control, forced GPU replay
was 0.93× as fast as RAM. Keep size and budget in reports when comparing workloads.

A separate 512 MiB policy run on Bloom reserved 127 MiB, held 16 frames in textures and
44 in RAM. Two subsequent loops produced 32 GPU and 88 RAM hits. All 180 source slots
completed. This run exercised overflow while the Rust suite was active and is excluded
from latency comparisons.

## Original 1080p baseline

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

## The 100× budget from the original baseline

At the measured throughput, a 100× export would have **122–155 microseconds per frame**
including amortized setup, encoding and mux. Serial encoding alone consumes over 8 ms.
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

## Further work

1. **Measure synchronization before changing it.** The [shared output](../crates/aster-renderer/src/shared_preview_output.rs)
   submits a texture copy then waits for the GPU. This time includes outstanding rendering.
   The [broker](../electron/native-preview-broker.ts) waits for consumer release before
   completing each request. Trace GPU timestamps separately and evaluate direct output into
   the leased surface where the format and usage allow it. Preserve the producer completion
   fence and consumer lifetime. Bound the queue and discard superseded requests before submission.
2. **Target 100× only where work can be skipped.** Profile long, expensive repeated subtrees
   and local edits on large compositions. Measure the portion of total time invalidated by
   a change. Reuse time-independent GPU results across revisions only with matching inputs,
   masks, sampling halos and color settings. A full-frame temporal effect or changed camera
   can invalidate that assumption. Compare with a fresh render at the same address and
   quality, including reverse seeks. Report a stage gain separately from total job speed.

## Source writeback and gesture measurements

Use `pnpm build` followed by `node scripts/bench-source.mjs --runs 7`. The benchmark creates
Blue Hour and converts Enchanted Love without a soundtrack in a temporary directory. Each cold
build includes a new worker. Each timed edit increments one static X coordinate, sends the
operation to the warm worker and awaits publication of the snapshot. The script checks the
affected files, requires zero overrides and reopens the result in a fresh worker. It reports
caller event-loop gaps using a 1 ms timer, including timer jitter. These gaps measure Node
responsiveness. They do not measure displayed frames.

A local Apple M1 Pro run with Node 22.23.4 gave the following results. The editor's 220 ms
coalescing interval precedes the measured worker request in normal interactive use.

| Project | Compositions | Layers | Cold build | Median writeback | Longest caller gap during writeback |
| --- | ---: | ---: | ---: | ---: | ---: |
| Blue Hour | 2 | 53 | 314 ms | 15.5 ms | 1.36 ms |
| Enchanted Love | 154 | 1,503 | 1,086 ms | 158.9 ms | 1.47 ms |

For an input comparison, open identical compiled snapshots through the source and snapshot
entry points in isolated Electron profiles. Use normal viewport presentation in a 1440 × 900
window at device scale 2, seek Blue Hour to 2 s, select the time label and send trusted pointer
moves near 60 Hz. Measure from the pointer listener to the selection outline DOM mutation.
Hold the pointer for 340 ms halfway through and compare source and snapshot fingerprints.
Cancel the first gesture with Escape, commit the second, then undo and redo. Alternate runs in
source, snapshot, snapshot, source order.

The local hidden-window sample recorded 224 moves and 224 outline updates per mode. Median and
p95 outline latency measured 2.3 and 3.6 ms for source, 2.2 and 3.4 ms for the snapshot. During
the hold there were no writes. Release produced one source sync after 224–226 ms. These short
runs exclude GPU completion and display scanout and cannot establish a latency guarantee.

Run `node scripts/author-editor-smoke.mjs` for the end-to-end MCP, desktop, watcher and media
round trip. Run `node scripts/author-smoke.mjs` for CLI validation, GPU sampling and MP4 output.

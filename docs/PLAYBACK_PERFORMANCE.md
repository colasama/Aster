# Playback presentation

Playback uses the audio clock (or a monotonic fallback) to evaluate each frame at an absolute composition time. Only explicit `setTime` actions advance the seek revision. UI acknowledgements use `setPlaybackTime`, so an expensive React commit cannot be mistaken for a scrub and restart the audio graph.

The application owns the playback hook. Timeline and graph panels subscribe to presentation without
creating additional playback loops; closing or rearranging panels does not stop the audio clock.

GPU presentation and the timeline playhead subscribe directly to playback frames. Inspector values and other React consumers receive time at 10 Hz; pausing publishes the exact last presented time immediately. Static previews still render on project, selection, preview quality, or time changes. Viewer zoom and layout changes retain the existing composition-sized preview target. Export sessions retain exclusive ownership of the render target, and imported fonts must be ready before subscribing to presentation.

Stationary timeline rows consume a memoized document/selection context rather than the clock and
profiler context. A memoized row list also isolates them from parent transport renders. Expanded
property values still consume sampled time. Pointer handlers read the latest action references and
resolve the current snap targets once at pointer-down, so avoiding marker renders does not leave a
stale playhead in a subsequent drag. Project edits, selection, zoom and gesture previews still
invalidate the row list normally.

Frame-rate smoothing includes intervals longer than 100 ms during continuous playback. Only idle
gaps (including entering playback after an idle preview) use the nominal initial interval; replacing
a real playback stall with 16.67 ms would incorrectly report approximately 60 FPS.

## Measurement

Use the same project, viewport size, preview quality, app build, and GPU for both runs. Warm imported assets first. Measure at least six seconds of actual playback, recording renderer CPU/GPU time, presentation intervals, wall-clock time, and composition time advancement. A renderer-only benchmark cannot expose React scheduling costs. Do not equate display refresh callbacks or export throughput with actual preview FPS.

Also count distinct source-frame addresses reached by playback events over the measured source
span. Bursts of fast submissions separated by long React commits can have a high mean submission
rate while skipping many 30 FPS source frames. Record coverage and tail intervals alongside the
mean; this still measures submitted work, not physical display scanout. Capture development and
production builds separately because React development diagnostics can amplify repeated prop
diffing, especially large keyframe snap-target arrays.

See the [render and preview study](RENDER_PERFORMANCE.md) for a reproducible benchmark of native export, shared surfaces and cache replay.

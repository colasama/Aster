/// Time-sampled inputs supplied by the host. Kernels never own project or GPU state.
pub trait Frame {
    fn value(&self, key: &str, fallback: f64) -> f64;
    /// Sample an animated scalar relative to this frame. Static hosts hold their current value.
    fn value_at_offset(&self, key: &str, fallback: f64, _seconds: f64) -> f64 {
        self.value(key, fallback)
    }
    /// A scene clock already held by Posterize Time, in composition seconds.
    fn held_time(&self) -> Option<f64> {
        None
    }
    /// Duration of a source frame in seconds. Standalone samplers use the default clock.
    fn frame_duration(&self) -> f64 {
        1.0 / 60.0
    }
    /// Pixel displacement from the current layer origin at a relative time in seconds.
    fn displacement(&self, _seconds: f64) -> [f64; 2] {
        [0.0; 2]
    }
    fn gradient_color(&self, key: &str, fallback: f64) -> f64;
    fn lut_domain(&self) -> ([f64; 3], [f64; 3]);
    fn round(&self, value: f64) -> f64;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Execution {
    FusedPixel,
    MultiPass,
    Compute,
    Temporal,
}

#[derive(Clone, Copy, Debug)]
pub struct Definition {
    pub execution: Execution,
    pub pixels: &'static [(&'static str, f64)],
    pub color_tracks: &'static [&'static str],
    pub uses_lut: bool,
    pub encode: fn(&dyn Frame) -> [f64; 16],
}

impl Definition {
    pub const fn new(
        execution: Execution,
        pixels: &'static [(&'static str, f64)],
        encode: fn(&dyn Frame) -> [f64; 16],
    ) -> Self {
        Self {
            execution,
            pixels,
            color_tracks: &[],
            uses_lut: false,
            encode,
        }
    }
}

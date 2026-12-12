/// Time-sampled inputs supplied by the host. Kernels never own project or GPU state.
pub trait Frame {
    fn value(&self, key: &str, fallback: f64) -> f64;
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

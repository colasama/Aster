use aster_render_ir::Extent2d;

/// Allocated mip counts, including a guard level for fractional LOD sampling.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct PyramidLevels {
    pub blur: u32,
    pub glow: u32,
}

impl PyramidLevels {
    pub fn full_count(size: Extent2d) -> u32 {
        let width = size.width.div_ceil(2).max(1);
        let height = size.height.div_ceil(2).max(1);
        (width.max(height).ilog2() + 1).min(8)
    }

    pub fn for_program(
        size: Extent2d,
        operations: &[u8],
        uses_blur: bool,
        uses_glow: bool,
    ) -> Self {
        let full = Self::full_count(size);
        if !operations.len().is_multiple_of(64) {
            return Self {
                blur: if uses_blur { full } else { 0 },
                glow: if uses_glow { full } else { 0 },
            };
        }
        let mut blur_radius = 0.0_f32;
        let mut glow_radius = 0.0_f32;
        let mut samples_blur = false;
        for operation in operations.chunks_exact(64) {
            let mut lanes = [0.0_f32; 16];
            for (value, bytes) in lanes.iter_mut().zip(operation.chunks_exact(4)) {
                *value = f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
            }
            // Malformed or future programs retain the full pyramid instead of guessing a bound.
            if lanes.iter().any(|value| !value.is_finite())
                || !aster_effects::Opcode::valid(lanes[0])
            {
                return Self {
                    blur: if uses_blur { full } else { 0 },
                    glow: if uses_glow { full } else { 0 },
                };
            }
            let (radius, glow) = aster_effects::Opcode::radii(&lanes);
            if aster_effects::Opcode::samples_pyramid(&lanes, radius) {
                samples_blur = true;
                blur_radius = blur_radius.max(radius);
            }
            glow_radius = glow_radius.max(glow);
        }
        let count = |enabled: bool, radius: f32| {
            if !enabled {
                0
            } else if !radius.is_finite() {
                full
            } else {
                // Keep an extra level beyond ceil(LOD) for interpolation and GPU log2
                // rounding at boundaries. Supplied max-LOD uniforms remain unchanged.
                let lod = (f64::from(radius.max(1.0)) / 3.0).log2().max(0.0);
                (lod.ceil() as u32).saturating_add(2).min(full)
            }
        };
        Self {
            blur: count(uses_blur && samples_blur, blur_radius),
            glow: count(uses_glow, glow_radius),
        }
    }

    pub fn union(self, other: Self) -> Self {
        Self {
            blur: self.blur.max(other.blur),
            glow: self.glow.max(other.glow),
        }
    }
}

#[cfg(test)]
#[path = "pyramid_levels_tests.rs"]
mod tests;

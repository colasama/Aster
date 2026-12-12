use aster_render_ir::Extent2d;

use crate::layer_plan::LayerPlan;

pub(crate) struct RegionProgram;

impl RegionProgram {
    /// Only bounded, alpha-local programs are admitted. Neutral base controls and bounded color
    /// parameters keep transparent pixels finite; warps and unproved sampling routes stay full-frame.
    pub fn padding(plan: &LayerPlan, size: Extent2d) -> Option<f64> {
        if plan.uniforms.len() != 96 || !plan.operations.len().is_multiple_of(64) {
            return None;
        }
        let mut uniforms = [0.0_f32; 24];
        for (value, bytes) in uniforms.iter_mut().zip(plan.uniforms.chunks_exact(4)) {
            *value = f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        }
        if uniforms.iter().any(|value| !value.is_finite())
            || uniforms[0] != size.width as f32
            || uniforms[1] != size.height as f32
            || [3, 6, 7, 8, 10, 11, 12, 13, 15, 21]
                .iter()
                .any(|index| uniforms[*index] != 0.0)
            || [4, 5, 14, 17, 22]
                .iter()
                .any(|index| uniforms[*index] != 1.0)
        {
            return None;
        }
        let mut padding = 2.0_f64;
        for bytes in plan.operations.chunks_exact(64) {
            let mut op = [0.0_f32; 16];
            for (value, bytes) in op.iter_mut().zip(bytes.chunks_exact(4)) {
                *value = f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
            }
            if op.iter().any(|value| !value.is_finite()) {
                return None;
            }
            padding += aster_effects::Opcode::padding(&op)?;
        }
        Some(padding)
    }
}

use std::ops::Range;

use aster_effects::Opcode;
use aster_render_ir::Extent2d;

use crate::{RenderError, pyramid_levels::PyramidLevels};

/// One draw over a consecutive range of the validated program. The original
/// opcode set remains the pipeline key, even for layers that require many draws.
pub(crate) struct LayerStage {
    pub bytes: Range<usize>,
    pub uniforms: [u8; 96],
    pub pyramids: PyramidLevels,
    pub glow_threshold: f32,
}

impl LayerStage {
    pub fn split(
        size: Extent2d,
        operations: &[u8],
        uniforms: &[u8],
    ) -> Result<Vec<Self>, RenderError> {
        let mut base: [u8; 96] = uniforms
            .try_into()
            .map_err(|_| RenderError::Invalid("layer uniform size".into()))?;
        let mut stages = Vec::new();
        let mut start = 0;
        let mut mask = None;
        let mut dirty = false;
        let mut styles = true;
        let mut time = f32::from_le_bytes([base[8], base[9], base[10], base[11]]);
        for (index, op) in operations.chunks_exact(64).enumerate() {
            let code = f32::from_le_bytes([op[0], op[1], op[2], op[3]]);
            if code == Opcode::MASK_BEGIN as f32 {
                mask = Some(index * 64);
                continue;
            }
            if code == Opcode::MASK_END as f32 {
                mask = None;
                continue;
            }
            if code == 30.0 {
                let rate = f32::from_le_bytes([op[4], op[5], op[6], op[7]]).max(1.0);
                time = if f32::from_le_bytes([op[8], op[9], op[10], op[11]]) > 0.5 {
                    f32::from_le_bytes([op[12], op[13], op[14], op[15]])
                } else {
                    (time * rate).floor() / rate
                };
                continue;
            }
            // Styles share the same unstyled silhouette. Applying one style
            // must not turn its shadow or glow into the next style's matte.
            let style = matches!(code as u32, 45 | 132..=139);
            let boundary = mask.unwrap_or(index * 64);
            if dirty && Opcode::reads_source(code as u32) && !(style && styles) && boundary > start
            {
                stages.push(Self::new(size, operations, start..boundary, base));
                start = boundary;
                // Apply the layer's base grade once and its finish controls last.
                for lane in [3, 6, 7, 11, 15, 21] {
                    base[lane * 4..lane * 4 + 4].fill(0);
                }
                for lane in [4, 5, 14, 22] {
                    base[lane * 4..lane * 4 + 4].copy_from_slice(&1.0f32.to_le_bytes());
                }
                base[8..12].copy_from_slice(&time.to_le_bytes());
                styles = true;
            }
            dirty = true;
            styles &= style;
        }
        stages.push(Self::new(size, operations, start..operations.len(), base));
        Ok(stages)
    }

    fn new(size: Extent2d, operations: &[u8], bytes: Range<usize>, mut uniforms: [u8; 96]) -> Self {
        let ops = &operations[bytes.clone()];
        let mut glow = false;
        let mut blur = false;
        let mut glow_threshold = 0.0_f32;
        for op in ops.chunks_exact(64) {
            let code = f32::from_le_bytes([op[0], op[1], op[2], op[3]]);
            blur |= Opcode::uses_blur(code);
            if code == Opcode::GLOW {
                glow = true;
                glow_threshold = f32::from_le_bytes([op[4], op[5], op[6], op[7]]);
            }
        }
        if bytes.end < operations.len() {
            uniforms[48..56].fill(0);
        }
        uniforms[64..68].copy_from_slice(&((ops.len() / 64) as f32).to_le_bytes());
        uniforms[76..80].copy_from_slice(&f32::from(u8::from(glow)).to_le_bytes());
        Self {
            bytes,
            uniforms,
            glow_threshold,
            pyramids: PyramidLevels::for_program(size, ops, blur, glow),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn feather_reads_the_previous_matte_and_keeps_a_mask_together() -> Result<(), RenderError> {
        let mut bytes = Vec::new();
        for code in [210.0_f32, 106.0, 174.0, 107.0, 38.0] {
            bytes.extend_from_slice(&code.to_le_bytes());
            bytes.extend_from_slice(&[0; 60]);
        }
        let stages = LayerStage::split(
            Extent2d {
                width: 320,
                height: 180,
            },
            &bytes,
            &[0; 96],
        )?;
        assert_eq!(stages.len(), 2);
        assert_eq!(stages[0].bytes, 0..64);
        assert_eq!(stages[1].bytes, 64..320);
        Ok(())
    }
}

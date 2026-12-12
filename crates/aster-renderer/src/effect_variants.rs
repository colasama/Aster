use std::collections::BTreeSet;

use crate::{RenderError, SuppliedFrame, output::OutputPipelines};

pub(crate) struct EffectProgram;

impl EffectProgram {
    pub fn codes(operations: &[u8]) -> Option<Vec<u32>> {
        if operations.is_empty() || !operations.len().is_multiple_of(64) {
            return None;
        }
        let mut codes = BTreeSet::new();
        for op in operations.chunks_exact(64) {
            let code = f32::from_le_bytes([op[0], op[1], op[2], op[3]]);
            if !aster_effects::Opcode::specializable(code) {
                return None;
            }
            codes.insert(code as u32);
        }
        Some(codes.into_iter().collect())
    }
}

impl OutputPipelines {
    /// Cache by reachable opcodes, not animated parameter values. Once full, new sets use the
    /// generic pipeline, bounding both resident pipelines and compilation work for the session.
    pub(crate) fn prepare_variants(
        &mut self,
        device: &wgpu::Device,
        frame: &SuppliedFrame,
        limit: usize,
    ) -> Result<(), RenderError> {
        for plan in std::iter::once(&frame.scene)
            .chain(frame.surfaces.targets.iter().map(|target| &target.scene))
            .flat_map(|scene| scene.layers.values())
        {
            if plan.operations.is_empty() {
                continue;
            }
            let Some(codes) = &plan.codes else {
                self.prepare_effects(device)?;
                continue;
            };
            if self.variants.contains_key(codes) {
                continue;
            }
            if self.variants.len() >= limit {
                self.prepare_effects(device)?;
                continue;
            }
            let module = self
                .post_shader
                .variant(codes)
                .map_err(RenderError::Invalid)?;
            let pipeline = self.build_effect_pipeline(device, module)?;
            self.variants.insert(codes.clone(), pipeline);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::EffectProgram;

    #[test]
    fn variant_identity_ignores_parameters_and_preserves_opcode_coverage() {
        let mut operations = vec![0; 3 * 64];
        for (index, code) in [105_f32, 12.0, 105.0].into_iter().enumerate() {
            operations[index * 64..index * 64 + 4].copy_from_slice(&code.to_le_bytes());
        }
        assert_eq!(EffectProgram::codes(&operations), Some(vec![12, 105]));
        operations[4..8].copy_from_slice(&17_f32.to_le_bytes());
        assert_eq!(EffectProgram::codes(&operations), Some(vec![12, 105]));
        operations[..4].copy_from_slice(&134_f32.to_le_bytes());
        assert_eq!(EffectProgram::codes(&operations), Some(vec![12, 105, 134]));
        for unknown in [0.0_f32, 269.0, -1.0, 2.5, f32::NAN, f32::INFINITY] {
            operations[..4].copy_from_slice(&unknown.to_le_bytes());
            assert!(EffectProgram::codes(&operations).is_none());
        }
        assert!(EffectProgram::codes(&[]).is_none());
        assert!(EffectProgram::codes(&[0; 63]).is_none());
    }
}

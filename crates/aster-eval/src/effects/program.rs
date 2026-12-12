use super::{EffectSampling, EffectTrack, SampledFrame};
use crate::EvaluationError;
use aster_effects::{Effects, Opcode};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectProgram {
    pub data: Vec<f32>,
    pub count: usize,
    pub uses_blur: bool,
    pub uses_glow: bool,
    pub glow_threshold: f64,
}

impl EffectProgram {
    /// Layers arrive in composition order; operations follow back-to-front render order.
    pub fn compile(
        layers: &[Vec<EffectTrack>],
        time: f64,
        pixel_scale: f64,
    ) -> Result<Self, EvaluationError> {
        Self::compile_slices(
            &layers.iter().map(Vec::as_slice).collect::<Vec<_>>(),
            time,
            pixel_scale,
        )
    }

    pub(crate) fn compile_slices(
        layers: &[&[EffectTrack]],
        time: f64,
        pixel_scale: f64,
    ) -> Result<Self, EvaluationError> {
        Self::compile_sampled(layers, time, pixel_scale, None)
    }

    pub(crate) fn compile_sampled(
        layers: &[&[EffectTrack]],
        time: f64,
        pixel_scale: f64,
        sampling: Option<&EffectSampling<'_>>,
    ) -> Result<Self, EvaluationError> {
        if !time.is_finite() || !pixel_scale.is_finite() {
            return Err(EvaluationError::InvalidTime);
        }
        let mut program = Self {
            data: vec![0.0; 64 * 16],
            count: 0,
            uses_blur: false,
            uses_glow: false,
            glow_threshold: 0.0,
        };
        for layer in layers.iter().rev() {
            for effect in *layer {
                if !effect.enabled {
                    continue;
                }
                let Some(definition) = Effects::lookup(&effect.effect_type) else {
                    continue;
                };
                let mut frame = effect.evaluate(time)?;
                frame.scale_pixels(definition.pixels, pixel_scale)?;
                let sampled = SampledFrame {
                    track: effect,
                    current: &frame,
                    sampling,
                    pixels: definition.pixels,
                    pixel_scale,
                    error: Default::default(),
                };
                let operation = (definition.encode)(&sampled);
                if let Some(error) = sampled.error.into_inner() {
                    return Err(error);
                }
                if let Some(mask) = &effect.mask {
                    let mut operation = [0.0; 16];
                    operation[0] = Opcode::MASK_BEGIN;
                    for (out, value) in operation[1..9].iter_mut().zip(mask.uniforms(pixel_scale)?)
                    {
                        *out = f64::from(value);
                    }
                    program.emit(operation)?;
                }
                program.emit(operation)?;
                if effect.mask.is_some() {
                    let mut operation = [0.0; 16];
                    operation[0] = Opcode::MASK_END;
                    program.emit(operation)?;
                }
            }
        }
        Ok(program)
    }

    fn emit(&mut self, operation: [f64; 16]) -> Result<(), EvaluationError> {
        // The fixed shared shader ABI admits exactly 64 operations, including masks.
        if self.count >= 64 {
            return Ok(());
        }
        let packed = operation.map(|v| v as f32);
        if packed.iter().any(|v| !v.is_finite()) {
            return Err(EvaluationError::InvalidProperty(
                "nonfinite effect operation".into(),
            ));
        }
        self.uses_blur |= Opcode::uses_blur(packed[0]);
        if packed[0] == Opcode::GLOW {
            self.uses_glow = true;
            self.glow_threshold = self.glow_threshold.max(f64::from(packed[1]));
        }
        self.data[self.count * 16..(self.count + 1) * 16].copy_from_slice(&packed);
        self.count += 1;
        Ok(())
    }
}

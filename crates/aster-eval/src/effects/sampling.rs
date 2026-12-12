use super::{EffectFrame, EffectTrack};
use crate::{EvaluationError, ExpressionContext};
use aster_effect_api::Frame;
use std::cell::OnceCell;

/// Evaluated on demand so ordinary pixel programs never sample adjacent poses.
pub(crate) struct EffectSampling<'a> {
    pub frame_duration: f64,
    pub displacement: &'a dyn Fn(f64) -> Result<[f64; 2], EvaluationError>,
}

pub(super) struct SampledFrame<'a> {
    pub track: &'a EffectTrack,
    pub current: &'a EffectFrame,
    pub sampling: Option<&'a EffectSampling<'a>>,
    pub pixels: &'a [(&'a str, f64)],
    pub pixel_scale: f64,
    // The plugin ABI returns scalar values. Surface the first sampling error before emitting the op.
    pub error: OnceCell<EvaluationError>,
}

impl Frame for SampledFrame<'_> {
    fn value(&self, key: &str, fallback: f64) -> f64 {
        self.current.value(key, fallback)
    }

    fn gradient_color(&self, key: &str, fallback: f64) -> f64 {
        self.current.gradient_color(key, fallback)
    }

    fn lut_domain(&self) -> ([f64; 3], [f64; 3]) {
        self.current.lut_domain()
    }

    fn round(&self, value: f64) -> f64 {
        self.current.round(value)
    }

    fn held_time(&self) -> Option<f64> {
        self.sampling.map(|_| self.current.time)
    }

    fn frame_duration(&self) -> f64 {
        self.sampling
            .map_or_else(|| self.current.frame_duration(), |s| s.frame_duration)
    }

    fn displacement(&self, seconds: f64) -> [f64; 2] {
        let Some(sampling) = self.sampling else {
            return [0.0; 2];
        };
        match (sampling.displacement)(seconds) {
            Ok(delta) => delta.map(|distance| distance * self.pixel_scale),
            Err(error) => {
                self.error.get_or_init(|| error);
                [0.0; 2]
            }
        }
    }

    fn value_at_offset(&self, key: &str, fallback: f64, seconds: f64) -> f64 {
        let time = self.current.time + seconds;
        let Some(track) = self.track.parameters.get(key) else {
            return self.current.value(key, fallback);
        };
        let sample = match &track.value {
            Some(value) => match value.evaluate(time) {
                Ok(value) => value,
                Err(error) => {
                    self.error.get_or_init(|| error);
                    return fallback;
                }
            },
            None => fallback,
        };
        let apply = |value| match &track.expression {
            Some(expression) => expression.evaluate(ExpressionContext { time, value }),
            None => value,
        };
        // Mirror EffectFrame::scale_pixels, including expression evaluation after scaling.
        if self.pixel_scale != 1.0 && self.pixels.iter().any(|(name, _)| *name == key) {
            apply(apply(sample) * self.pixel_scale)
        } else {
            apply(sample)
        }
    }
}

use aster_eval::{TextAnimatorTrack, TextExposurePlan};
use aster_render_ir::Extent2d;
use aster_text::{NativeFont, TextLayoutResult, TextShaper};

use crate::{
    ProjectRenderError, ProjectTextPaint, ProjectTextRequest, text_paint::TextPaintEvaluator,
    text_raster::TextRasterPreparation, text_style::ProjectTextStyle,
};

/// A single layout and union surface for all shutter samples. Paints stay in authored units.
pub(crate) struct TextPaintPreparation {
    pub bounds: [f64; 4],
    pub size: Extent2d,
    pub paints: Vec<ProjectTextPaint>,
    pub samples: Vec<(usize, f32)>,
}

impl TextPaintPreparation {
    pub fn evaluate(
        style: &ProjectTextStyle,
        request: &ProjectTextRequest,
        animation: (Option<&TextAnimatorTrack>, Option<&TextExposurePlan>),
        fonts: &[NativeFont],
        layout: &TextLayoutResult,
        shaper: &TextShaper,
        maximum_pixels: u64,
    ) -> Result<Self, ProjectRenderError> {
        let (track, exposure) = animation;
        let mut paints = Vec::new();
        let mut samples = Vec::new();
        let mut glyphs = 0;
        let mut append = |time: f64| -> Result<usize, ProjectRenderError> {
            let frame = track.map(|t| t.evaluate(time)).transpose()?;
            let runs = TextPaintEvaluator::evaluate(
                style,
                layout,
                frame.as_ref(),
                1.,
                &request.locale,
                fonts,
                shaper,
            )?;
            glyphs += runs.iter().map(|r| r.shaped.glyphs.len()).sum::<usize>();
            if paints.len() + runs.len() > 65_536 || glyphs > 65_536 {
                return Err(ProjectRenderError::Invalid(
                    "text sample work exceeds budget".into(),
                ));
            }
            paints.extend(runs);
            Ok(paints.len())
        };
        if let Some(plan) = exposure {
            if plan.samples.len() > 128
                || !(0.0..=1.0).contains(&plan.transparent_weight)
                || (plan.samples.iter().map(|s| s.weight).sum::<f64>() + plan.transparent_weight
                    - 1.)
                    .abs()
                    > 1e-10
            {
                return Err(ProjectRenderError::Invalid(
                    "text exposure budget or weight".into(),
                ));
            }
            for sample in &plan.samples {
                if !sample.local_time.is_finite() || !(0.0..=1.0).contains(&sample.weight) {
                    return Err(ProjectRenderError::Invalid("text exposure sample".into()));
                }
                samples.push((append(sample.local_time)?, sample.weight as f32));
            }
        } else {
            append(request.source_time)?;
        }
        let measured = TextRasterPreparation::bounds(style.size, style.font_size, &paints, fonts)?;
        let bounds = request.bounds.unwrap_or(measured);
        if bounds
            .iter()
            .any(|n| !n.is_finite() || n.abs() > 1_048_576.)
            || bounds[2] < 1.
            || bounds[3] < 1.
            || bounds[0] > measured[0]
            || bounds[1] > measured[1]
            || bounds[0] + bounds[2] < measured[0] + measured[2]
            || bounds[1] + bounds[3] < measured[1] + measured[3]
        {
            return Err(ProjectRenderError::Invalid(
                "text union bounds do not contain measured ink".into(),
            ));
        }
        let scale = request
            .resolution_scale
            .min(request.maximum_dimension as f64 / bounds[2].max(bounds[3]));
        let size = Extent2d {
            width: (bounds[2] * scale).ceil().max(1.) as u32,
            height: (bounds[3] * scale).ceil().max(1.) as u32,
        };
        if u64::from(size.width) * u64::from(size.height) > maximum_pixels {
            return Err(ProjectRenderError::Invalid(
                "native text pixel budget exceeded".into(),
            ));
        }
        Ok(Self {
            bounds,
            size,
            paints,
            samples,
        })
    }
}

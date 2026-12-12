use super::{EvaluatedSceneLayer, SceneProject};
use crate::{BundleEffect, EffectContext, EffectPreparation, EvaluationError, PreparedEffect};
use aster_render_ir::{CompositionIdentity, FrameHeaderSlice};
use std::collections::BTreeMap;

impl SceneProject {
    pub fn plan_effects(
        &self,
        header: FrameHeaderSlice,
        layers: &[EvaluatedSceneLayer],
        context: EffectContext,
        mip_level_count: u32,
    ) -> Result<Vec<BundleEffect>, EvaluationError> {
        let CompositionIdentity::Unicode(composition_id) = &header.composition_id else {
            return Err(EvaluationError::InvalidScene(
                "effect composition identity".into(),
            ));
        };
        let index = self.composition_index(composition_id)?;
        let [width, height] = self.compositions[index].size;
        let pixel_scale = (f64::from(header.render_target.width) / width)
            .min(f64::from(header.render_target.height) / height);
        let mut positions = BTreeMap::new();
        let mut result: Vec<BundleEffect> = Vec::new();
        for entry in layers {
            let source = self.composition_index(&entry.source_composition_id)?;
            let layer_index = *self.compositions[source]
                .layer_indices
                .get(&entry.layer_id)
                .ok_or_else(|| EvaluationError::InvalidScene("effect layer is absent".into()))?;
            let layer = &self.project.compositions[source].layers[layer_index];
            let tracks = &self.compositions[source].layers[layer_index].effects;
            let rate = &self.project.compositions[source].frame_rate;
            let frame_duration = Self::number(&rate.denominator)? / Self::number(&rate.numerator)?;
            if !frame_duration.is_finite() || frame_duration <= 0.0 {
                return Err(EvaluationError::InvalidScene(
                    "invalid source frame duration".into(),
                ));
            }
            let origin = std::cell::Cell::new(None);
            let displacement = |seconds| {
                if seconds == 0.0 {
                    return Ok([0.0; 2]);
                }
                let pose = |offset| {
                    self.world_transform(
                        &entry.source_composition_id,
                        &entry.layer_id,
                        entry.local_time + offset,
                    )
                };
                let current = if let Some(position) = origin.get() {
                    position
                } else {
                    let position = pose(0.0)?.position;
                    origin.set(Some(position));
                    position
                };
                let other = pose(seconds)?.position;
                let dx = other[0] - current[0];
                let dy = other[1] - current[1];
                Ok(match entry.motion_axes {
                    Some([x, y]) => [dx * x[0] + dy * y[0], dx * x[1] + dy * y[1]],
                    None => [dx, dy],
                })
            };
            let prepared = PreparedEffect::prepare_sampled(
                layer,
                tracks,
                EffectPreparation {
                    header: header.clone(),
                    instance_id: entry.instance_id.clone(),
                    context,
                    time: entry.local_time,
                    pixel_scale,
                    mip_level_count,
                },
                Some(&crate::effects::EffectSampling {
                    frame_duration,
                    displacement: &displacement,
                }),
            )?;
            let effect = BundleEffect {
                instance_id: CompositionIdentity::Unicode(entry.instance_id.clone()),
                prepared,
            };
            // Map replacement preserves the position of the first insertion.
            if let Some(index) = positions.get(&entry.instance_id) {
                result[*index] = effect;
            } else {
                positions.insert(entry.instance_id.clone(), result.len());
                result.push(effect);
            }
        }
        Ok(result)
    }
}

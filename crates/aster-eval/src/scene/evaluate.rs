use super::{EvaluatedSceneLayer, PrecompositionSurface, SceneProject};
use crate::{EvaluatedTransform, EvaluationError};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Default)]
struct Evaluation {
    transforms: BTreeMap<(usize, u64), Vec<Option<EvaluatedTransform>>>,
}

struct FlattenInput {
    composition: usize,
    time: f64,
    parent: Option<EvaluatedTransform>,
    instance_prefix: String,
    resource_prefix: String,
    selection_id: Option<String>,
    path: Vec<usize>,
}

impl SceneProject {
    pub fn camera(
        &self,
        composition_id: &str,
        time: f64,
    ) -> Result<Option<crate::EvaluatedCamera>, EvaluationError> {
        if !time.is_finite() {
            return Err(EvaluationError::InvalidTime);
        }
        let index = self.composition_index(composition_id)?;
        let composition = &self.compositions[index];
        for (layer, compiled) in self.project.compositions[index]
            .layers
            .iter()
            .zip(&composition.layers)
        {
            if let Some(camera) = &compiled.camera
                && layer.visible
                && time >= compiled.clock.in_point - 1e-9
                && time < compiled.out_point - 1e-9
            {
                let transform = self.world_transform(composition_id, &layer.id, time)?;
                return Ok(Some(camera.evaluate(
                    &transform,
                    time,
                    composition.size[0],
                )?));
            }
        }
        Ok(None)
    }

    pub fn visible_layer_ids(
        &self,
        composition_id: &str,
        time: f64,
    ) -> Result<Vec<String>, EvaluationError> {
        if !time.is_finite() {
            return Err(EvaluationError::InvalidTime);
        }
        let composition = self.composition_index(composition_id)?;
        Ok(self
            .visible_indices(composition, time)
            .into_iter()
            .map(|i| self.project.compositions[composition].layers[i].id.clone())
            .collect())
    }

    fn visible_indices(&self, composition: usize, time: f64) -> Vec<usize> {
        let layers = &self.project.compositions[composition].layers;
        let mut active: Vec<_> = layers
            .iter()
            .enumerate()
            .filter(|(index, layer)| {
                let compiled = &self.compositions[composition].layers[*index];
                layer.visible
                    && time >= compiled.clock.in_point - 1e-9
                    && time < compiled.out_point - 1e-9
            })
            .map(|(index, _)| index)
            .collect();
        if active.iter().any(|index| layers[*index].solo) {
            active.retain(|index| layers[*index].solo);
        }
        active
    }

    pub fn source_time(
        &self,
        composition_id: &str,
        layer_id: &str,
        time: f64,
        duration: f64,
    ) -> Result<f64, EvaluationError> {
        let composition = &self.compositions[self.composition_index(composition_id)?];
        let index = composition
            .layer_indices
            .get(layer_id)
            .ok_or_else(|| EvaluationError::InvalidScene("unknown layer".into()))?;
        composition.layers[*index].clock.evaluate(time, duration)
    }

    pub fn world_transform(
        &self,
        composition_id: &str,
        layer_id: &str,
        time: f64,
    ) -> Result<EvaluatedTransform, EvaluationError> {
        if !time.is_finite() {
            return Err(EvaluationError::InvalidTime);
        }
        let composition = self.composition_index(composition_id)?;
        let index = self.compositions[composition]
            .layer_indices
            .get(layer_id)
            .ok_or_else(|| EvaluationError::InvalidScene("unknown layer".into()))?;
        self.resolve_transform(composition, *index, time, None)
    }

    fn resolve_transform(
        &self,
        composition: usize,
        layer: usize,
        time: f64,
        evaluation: Option<&mut Evaluation>,
    ) -> Result<EvaluatedTransform, EvaluationError> {
        let layers = &self.compositions[composition].layers;
        // A one-off motion sample must not allocate a full scene cache for every time.
        let mut cache = evaluation.map(|evaluation| {
            evaluation
                .transforms
                .entry((composition, if time == 0. { 0 } else { time.to_bits() }))
                .or_insert_with(|| vec![None; layers.len()])
        });
        let mut path = Vec::new();
        let mut visited = BTreeSet::new();
        let mut current = layer;
        let mut cycle = false;
        let mut world = loop {
            if let Some(cached) = cache.as_ref().and_then(|values| values[current].as_ref()) {
                break cached.clone();
            }
            let local = layers[current].transform.evaluate(time)?;
            if !visited.insert(current) {
                cycle = true;
                break local;
            }
            path.push((current, local.clone()));
            match layers[current].parent {
                Some(parent) => current = parent,
                None => {
                    path.pop();
                    if let Some(values) = cache.as_mut() {
                        values[current] = Some(local.clone());
                    }
                    break local;
                }
            }
        };
        for (index, local) in path.into_iter().rev() {
            world = local.compose_parent(&world);
            if !cycle && let Some(values) = cache.as_mut() {
                values[index] = Some(world.clone());
            }
        }
        Ok(world)
    }

    pub fn evaluate(
        &self,
        composition_id: &str,
        time: f64,
    ) -> Result<Vec<EvaluatedSceneLayer>, EvaluationError> {
        if !time.is_finite() {
            return Err(EvaluationError::InvalidTime);
        }
        self.flatten(
            FlattenInput {
                composition: self.composition_index(composition_id)?,
                time,
                parent: None,
                instance_prefix: "root".into(),
                resource_prefix: "root".into(),
                selection_id: None,
                path: Vec::new(),
            },
            &mut Evaluation::default(),
        )
    }

    fn flatten(
        &self,
        input: FlattenInput,
        evaluation: &mut Evaluation,
    ) -> Result<Vec<EvaluatedSceneLayer>, EvaluationError> {
        if input.path.contains(&input.composition) {
            return Ok(Vec::new());
        }
        if input.path.len() >= self.limits.max_composition_depth {
            return Err(EvaluationError::InvalidScene(
                "composition depth budget exceeded".into(),
            ));
        }
        let composition = &self.compositions[input.composition];
        let source = &self.project.compositions[input.composition];
        let mut path = input.path.clone();
        path.push(input.composition);
        let motion_axes = input.parent.as_ref().map(|parent| {
            let (s, c) = parent.rotation[2].to_radians().sin_cos();
            let x = parent.scale[0] / 100.0;
            let y = parent.scale[1] / 100.0;
            [[x * c, x * s], [-y * s, y * c]]
        });
        let mut output = Vec::new();
        for index in self.visible_indices(input.composition, input.time) {
            if output.len() >= 65536 {
                break;
            }
            let layer = &source.layers[index];
            let compiled = &composition.layers[index];
            if layer.kind == "adjustment" && !input.path.is_empty() {
                return Err(EvaluationError::InvalidScene(
                    "nested adjustment requires a texture surface wrapper".into(),
                ));
            }
            let layer_time = compiled.sample_time(input.time)?;
            let shared_time = (layer_time == input.time).then_some(&mut *evaluation);
            let local =
                self.resolve_transform(input.composition, index, layer_time, shared_time)?;
            let clones = if layer.kind == "adjustment" {
                None
            } else {
                compiled
                    .cloner
                    .as_ref()
                    .map(|cloner| cloner.evaluate(layer_time, None))
                    .transpose()?
            };
            let count = clones.as_ref().map_or(1, |frame| frame.instances.len());
            for clone_index in 0..count {
                if output.len() >= 65536 {
                    break;
                }
                let clone = clones.as_ref().map(|frame| &frame.instances[clone_index]);
                let local =
                    clone.map_or_else(|| local.clone(), |instance| instance.compose(&local));
                let transform = match &input.parent {
                    Some(parent) => local.map_nested(parent, composition.size),
                    None => local,
                };
                let selection_id = match &input.selection_id {
                    Some(selection) => selection.clone(),
                    None => layer.id.clone(),
                };
                let instance_id = match clone {
                    Some(instance) => format!(
                        "{}/{}:clone-{}",
                        input.instance_prefix, layer.id, instance.index
                    ),
                    None => format!("{}/{}", input.instance_prefix, layer.id),
                };
                let resource_instance_id = format!("{}/{}", input.resource_prefix, layer.id);
                let mut surface = None;
                if let Some(nested_index) = compiled.nested {
                    let nested = &self.compositions[nested_index];
                    let time = compiled.clock.evaluate(layer_time, nested.duration)?;
                    if compiled.surface || nested.contains_camera {
                        surface = Some(PrecompositionSurface {
                            composition_id: self.project.compositions[nested_index].id.clone(),
                            time,
                            composition_path: path
                                .iter()
                                .map(|i| self.project.compositions[*i].id.clone())
                                .collect(),
                        });
                    } else {
                        let children = self.flatten(
                            FlattenInput {
                                composition: nested_index,
                                time,
                                parent: Some(transform.wrapper_size(compiled.size, nested.size)),
                                instance_prefix: instance_id,
                                resource_prefix: resource_instance_id,
                                selection_id: Some(selection_id),
                                path: path.clone(),
                            },
                            evaluation,
                        )?;
                        output.extend(children.into_iter().take(65536 - output.len()));
                        continue;
                    }
                }
                output.push(EvaluatedSceneLayer {
                    layer_id: layer.id.clone(),
                    source_composition_id: source.id.clone(),
                    transform,
                    local_time: layer_time,
                    motion_axes,
                    instance_id,
                    resource_instance_id,
                    selection_id,
                    precomposition_surface: surface,
                });
            }
        }
        Ok(output)
    }
}

impl super::CompiledLayer {
    fn sample_time(&self, time: f64) -> Result<f64, EvaluationError> {
        // Hold the source, transforms and effects at the same timeline address.
        // Visibility and trimming remain tied to the composition clock.
        let mut layer_time = time;
        for effect in &self.effects {
            if effect.enabled && effect.effect_type == "posterize-time" {
                let rate = effect
                    .evaluate(layer_time)?
                    .value("frameRate", 12.0)
                    .clamp(1.0, 240.0);
                let frame = layer_time * rate;
                // Preserve exact frame boundaries after division by a fractional rate.
                let nearest = frame.round();
                let held = if (frame - nearest).abs() <= frame.abs() * f64::EPSILON * 2.0 {
                    nearest
                } else {
                    frame.floor()
                };
                layer_time = held / rate;
            }
        }

        Ok(layer_time)
    }
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneQuery {
    pub visible_layer_ids: Vec<String>,
    pub geometry: Vec<LayerSelection>,
}

/// Selection uses the authored layer box, before clones, glyph cropping and post effects.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerSelection {
    pub id: String,
    pub visible: bool,
    pub local_time: f64,
    pub source_time: f64,
    pub transform: EvaluatedTransform,
    pub width: f64,
    pub height: f64,
    pub corners: [[f64; 2]; 4],
}

impl SceneProject {
    pub fn query(
        &self,
        composition_id: &str,
        time: f64,
        ids: &[String],
    ) -> Result<SceneQuery, EvaluationError> {
        if !time.is_finite() {
            return Err(EvaluationError::InvalidTime);
        }
        let index = self.composition_index(composition_id)?;
        let composition = &self.compositions[index];
        let layers = &self.project.compositions[index].layers;
        let visible = self.visible_indices(index, time);
        let mut result = SceneQuery {
            visible_layer_ids: visible.iter().map(|i| layers[*i].id.clone()).collect(),
            geometry: Vec::with_capacity(ids.len()),
        };
        if ids.is_empty() {
            return Ok(result);
        }
        let camera = match self.camera(composition_id, time)? {
            Some(camera) => camera,
            None => crate::CameraTrack::default_evaluated(
                composition.size,
                &crate::EvaluationLimits::default(),
            )?,
        };
        let projector =
            crate::CameraProjector::new(&camera.pose, &camera.projection, composition.size);
        let mut evaluation = Evaluation::default();
        for id in ids {
            let Some(&i) = composition.layer_indices.get(id) else {
                continue;
            };
            let layer = &layers[i];
            let compiled = &composition.layers[i];
            let local_time = compiled.sample_time(time)?;
            let transform = self.resolve_transform(
                index,
                i,
                local_time,
                (local_time == time).then_some(&mut evaluation),
            )?;
            let duration = if let Some(nested) = compiled.nested {
                self.compositions[nested].duration
            } else {
                layer
                    .source_id
                    .value()
                    .and_then(|id| self.project.sources.iter().find(|s| &s.id == id))
                    .and_then(|source| source.duration.value())
                    .map(Self::number)
                    .transpose()?
                    .unwrap_or(f64::INFINITY)
            };
            let source_time = compiled.clock.evaluate(local_time, duration)?;
            let [width, height] = if layer.kind == "solid"
                && let Some(solid) = layer.solid.value()
            {
                [Self::number(&solid.width)?, Self::number(&solid.height)?]
            } else if layer.three_dimensional
                && let Some(nested) = compiled.nested
            {
                self.compositions[nested].size
            } else {
                compiled.size
            };
            let corners = [[0., 0.], [width, 0.], [width, height], [0., height]].map(|[x, y]| {
                let local = [
                    (x - transform.anchor[0]) * transform.scale[0] / 100.,
                    (y - transform.anchor[1]) * transform.scale[1] / 100.,
                    -transform.anchor[2] * transform.scale[2] / 100.,
                ];
                let (_, [x, y, _]) =
                    transform.project_point(local, layer.three_dimensional, &projector);
                [x, y]
            });
            result.geometry.push(LayerSelection {
                id: id.clone(),
                visible: visible.binary_search(&i).is_ok(),
                local_time,
                source_time,
                transform,
                width,
                height,
                corners,
            });
        }
        Ok(result)
    }
}

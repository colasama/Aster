use super::{EvaluatedTransform, Evaluation, EvaluationError, SceneProject};
use crate::CameraProjector;

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneQuery {
    pub visible_layer_ids: Vec<String>,
    pub active_layer_count: usize,
    pub geometry: Vec<LayerSelection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pick_boxes: Option<Vec<PickBox>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instances: Option<Vec<SceneInstance>>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneInstance {
    pub instance_id: String,
    pub layer_id: String,
    pub name: String,
    pub kind: String,
    pub position: [f64; 3],
    pub rotation: [f64; 3],
    pub scale: [f64; 3],
    pub opacity: f64,
    pub three_dimensional: bool,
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
        pick_boxes: bool,
        instances: bool,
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
            active_layer_count: visible
                .iter()
                .filter(|&&i| !matches!(layers[i].kind.as_str(), "camera" | "light" | "null"))
                .count(),
            geometry: Vec::with_capacity(ids.len()),
            pick_boxes: None,
            instances: instances.then(Vec::new),
        };
        if ids.is_empty() && !pick_boxes && !instances {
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
        if pick_boxes || instances {
            let mut boxes = Vec::new();
            for entry in self.evaluate(composition_id, time)? {
                let layer = self.layer(&entry.source_composition_id, &entry.layer_id)?;
                if let Some(output) = &mut result.instances
                    && output.len() < 128
                {
                    let transform = &entry.transform;
                    let finite = |n: f64| if n.is_finite() { n } else { 0. };
                    let name = String::from_utf16_lossy(
                        &layer.name.encode_utf16().take(256).collect::<Vec<_>>(),
                    );
                    output.push(SceneInstance {
                        instance_id: entry.instance_id,
                        layer_id: entry.layer_id.clone(),
                        name,
                        kind: layer.kind.clone(),
                        position: transform.position.map(finite),
                        rotation: transform.rotation.map(finite),
                        scale: transform.scale.map(finite),
                        opacity: finite(transform.opacity),
                        three_dimensional: layer.three_dimensional,
                    });
                }
                if !pick_boxes
                    || self.layer(composition_id, &entry.selection_id)?.locked
                    || matches!(
                        layer.kind.as_str(),
                        "audio" | "camera" | "light" | "adjustment"
                    )
                {
                    continue;
                }
                let size = self.selection_size(layer)?;
                if let Some(corners) = PickBox::outline(
                    &entry.transform,
                    size,
                    layer.three_dimensional,
                    layer.kind == "mesh",
                    &projector,
                ) {
                    boxes.push(PickBox {
                        id: entry.selection_id,
                        corners,
                    });
                }
            }
            result.pick_boxes = pick_boxes.then_some(boxes);
        }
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
            let [width, height] = self.selection_size(layer)?;
            let corners = PickBox::plane(
                &transform,
                [width, height],
                layer.three_dimensional,
                0.,
                &projector,
            )
            .map(|[x, y, _]| [x, y]);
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

#[derive(Debug, serde::Serialize)]
pub struct PickBox {
    pub id: String,
    pub corners: Vec<[f64; 2]>,
}

impl PickBox {
    fn plane(
        transform: &EvaluatedTransform,
        [width, height]: [f64; 2],
        three_dimensional: bool,
        depth: f64,
        projector: &CameraProjector,
    ) -> [[f64; 3]; 4] {
        [[0., 0.], [width, 0.], [width, height], [0., height]].map(|[x, y]| {
            let local = [
                (x - transform.anchor[0]) * transform.scale[0] / 100.,
                (y - transform.anchor[1]) * transform.scale[1] / 100.,
                depth - transform.anchor[2] * transform.scale[2] / 100.,
            ];
            transform
                .project_point(local, three_dimensional, projector)
                .1
        })
    }

    fn outline(
        transform: &EvaluatedTransform,
        size: [f64; 2],
        three_dimensional: bool,
        mesh: bool,
        projector: &CameraProjector,
    ) -> Option<Vec<[f64; 2]>> {
        // Mesh selection follows the fitted box rather than reading back its triangles.
        let half_depth = if mesh && three_dimensional {
            (size[0] * transform.scale[0])
                .abs()
                .min((size[1] * transform.scale[1]).abs())
                * 0.0034
        } else {
            0.
        };
        let mut points = Vec::with_capacity(8);
        let depths = [-half_depth, half_depth];
        for &depth in &depths[..if half_depth > 0. { 2 } else { 1 }] {
            for [x, y, z] in Self::plane(transform, size, three_dimensional, depth, projector) {
                if x.is_finite() && y.is_finite() && (0.0..=1.0).contains(&z) {
                    points.push([x, y]);
                }
            }
        }
        points.sort_by(|a, b| a[0].total_cmp(&b[0]).then_with(|| a[1].total_cmp(&b[1])));
        points.dedup();
        if points.len() < 3 {
            return None;
        }
        // Monotone chain, clockwise in the composition's downwards Y axis.
        let mut hull = Vec::<[f64; 2]>::with_capacity(points.len() + 1);
        for reverse in [false, true] {
            let base = hull.len();
            for i in 0..points.len() {
                let p = points[if reverse { points.len() - 1 - i } else { i }];
                while hull.len() >= base + 2 {
                    let a = hull[hull.len() - 2];
                    let b = hull[hull.len() - 1];
                    if (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9 {
                        break;
                    }
                    hull.pop();
                }
                hull.push(p);
            }
            hull.pop();
        }
        (hull.len() >= 3).then_some(hull)
    }
}

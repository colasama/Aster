use super::{CompiledLayer, RenderIdentity, SceneProject};
use crate::EvaluationError;
use aster_types::editor::Layer;
use serde::Deserialize;
use serde_json::value::RawValue;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LayerReplacement {
    pub composition_id: String,
    pub id: String,
    pub layer: Box<RawValue>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LayerOrder {
    pub composition_id: String,
    pub ids: Vec<String>,
}

struct Replacement {
    layer: Layer,
    compiled: CompiledLayer,
}

#[derive(Default)]
struct CompositionChanges {
    order: Option<Vec<String>>,
    changed: BTreeMap<String, Replacement>,
}

type DirtyText = BTreeSet<(String, String)>;

impl SceneProject {
    /// Without an order record only existing slots may be replaced. An order lists every
    /// surviving ID, and every new ID needs a complete record in the same transaction.
    pub fn apply_layer_changes<T, E: From<EvaluationError>>(
        &mut self,
        changes: Vec<LayerReplacement>,
        orders: Vec<LayerOrder>,
        max_bytes: usize,
        validate: impl FnOnce(&SceneProject, &DirtyText) -> Result<T, E>,
    ) -> Result<T, E> {
        let mut bytes = self.document_bytes.ok_or_else(|| {
            EvaluationError::InvalidScene("layer updates require a file-backed scene".into())
        })?;
        if changes.len() > self.limits.max_project_layers
            || self.composition_indices.len() != self.compositions.len()
        {
            return Err(EvaluationError::InvalidScene(
                "ambiguous or oversized scene update".into(),
            )
            .into());
        }
        let mut staged = BTreeMap::<usize, CompositionChanges>::new();
        for order in orders {
            let c = self.composition_index(&order.composition_id)?;
            if staged
                .entry(c)
                .or_default()
                .order
                .replace(order.ids)
                .is_some()
            {
                return Err(
                    EvaluationError::InvalidScene("duplicate composition order".into()).into(),
                );
            }
        }
        let mut text = DirtyText::new();
        for change in changes {
            let c = self.composition_index(&change.composition_id)?;
            let edit = staged.entry(c).or_default();
            let composition = &self.compositions[c];
            let slot = composition.layer_indices.get(&change.id).copied();
            let old = slot.map(|i| &self.project.compositions[c].layers[i]);
            let layer: Layer = serde_json::from_str(change.layer.get())
                .map_err(|e| EvaluationError::InvalidScene(e.to_string()))?;
            let allowed = match old {
                Some(old) => Replacement::compatible(old, &layer),
                None => edit.order.is_some() && Replacement::local(&layer),
            };
            if layer.id != change.id || !allowed || edit.changed.contains_key(&layer.id) {
                return Err(EvaluationError::InvalidScene(
                    "invalid layer identity or resource admission".into(),
                )
                .into());
            }
            if layer.kind == "text" && old.is_none_or(|old| Replacement::text_changed(old, &layer))
            {
                text.insert((change.composition_id, change.id));
            }
            let mut compiled = CompiledLayer::compile(
                &layer,
                composition.size,
                &composition.layer_indices,
                &self.composition_indices,
                &self.limits,
                &self.evaluation_limits,
                &self.expression_limits,
            )?;
            compiled.material_id = RenderIdentity::from_document(&change.layer)?;
            compiled.document_bytes = change.layer.get().len();
            bytes += compiled.document_bytes;
            if let Some(i) = slot {
                bytes -= composition.layers[i].document_bytes;
            }
            edit.changed
                .insert(layer.id.clone(), Replacement { layer, compiled });
        }
        for (&c, edit) in &staged {
            if self.compositions[c].layer_indices.len() != self.compositions[c].layers.len() {
                return Err(
                    EvaluationError::InvalidScene("ambiguous layer replacement".into()).into(),
                );
            }
            if let Some(ids) = &edit.order {
                self.validate_order(c, ids, &edit.changed, &mut bytes, &mut text)?;
            }
        }
        if bytes > max_bytes {
            return Err(EvaluationError::InvalidScene(
                "updated scene exceeds document budget".into(),
            )
            .into());
        }
        // Exchange under exclusive access. The staged nodes now constitute the inverse edit.
        self.swap_layers(&mut staged);
        let result = self
            .validate_parents(&staged)
            .map_err(E::from)
            .and_then(|()| validate(self, &text));
        if result.is_err() {
            self.swap_layers(&mut staged);
        } else {
            self.document_bytes = Some(bytes);
        }
        result
    }

    fn validate_order(
        &self,
        c: usize,
        ids: &[String],
        changed: &BTreeMap<String, Replacement>,
        bytes: &mut usize,
        text: &mut DirtyText,
    ) -> Result<(), EvaluationError> {
        let composition = &self.project.compositions[c];
        let current = &self.compositions[c];
        let mut unique = BTreeSet::new();
        let mut audio = composition
            .layers
            .iter()
            .filter(|layer| matches!(layer.kind.as_str(), "audio" | "video"));
        for id in ids {
            if id.is_empty() || !unique.insert(id) {
                return Err(EvaluationError::InvalidScene(
                    "ambiguous layer order".into(),
                ));
            }
            if let Some(&index) = current.layer_indices.get(id) {
                if matches!(composition.layers[index].kind.as_str(), "audio" | "video")
                    && audio.next().map(|l| &l.id) != Some(id)
                {
                    return Err(EvaluationError::InvalidScene("audio order changed".into()));
                }
            } else if !changed.contains_key(id) {
                return Err(EvaluationError::InvalidScene("new layer is missing".into()));
            }
        }
        if changed.keys().any(|id| !unique.contains(id)) {
            return Err(EvaluationError::InvalidScene(
                "replacement is absent from layer order".into(),
            ));
        }
        for (layer, compiled) in composition.layers.iter().zip(&current.layers) {
            if !unique.contains(&layer.id) {
                if !Replacement::local(layer) {
                    return Err(EvaluationError::InvalidScene(
                        "removal requires resource admission".into(),
                    ));
                }
                *bytes -= compiled.document_bytes;
                if layer.kind == "text" {
                    text.insert((composition.id.clone(), layer.id.clone()));
                }
            }
        }
        *bytes = *bytes - composition.layers.len().saturating_sub(1) + ids.len().saturating_sub(1);
        Ok(())
    }

    fn swap_layers(&mut self, staged: &mut BTreeMap<usize, CompositionChanges>) {
        for (&c, edit) in staged {
            let layers = &mut self.project.compositions[c].layers;
            let compiled = &mut self.compositions[c];
            let Some(order) = &mut edit.order else {
                for (id, replacement) in &mut edit.changed {
                    let slot = compiled.layer_indices[id];
                    std::mem::swap(&mut layers[slot], &mut replacement.layer);
                    std::mem::swap(&mut compiled.layers[slot], &mut replacement.compiled);
                }
                continue;
            };
            let mut previous = BTreeMap::new();
            let mut prior_ids = Vec::with_capacity(layers.len());
            for (layer, node) in layers.drain(..).zip(compiled.layers.drain(..)) {
                prior_ids.push(layer.id.clone());
                previous.insert(
                    layer.id.clone(),
                    Replacement {
                        layer,
                        compiled: node,
                    },
                );
            }
            compiled.layer_indices.clear();
            for id in std::mem::replace(order, prior_ids) {
                let entry = edit
                    .changed
                    .remove(&id)
                    .or_else(|| previous.remove(&id))
                    .expect("validated order has a record for every layer");
                compiled.layer_indices.insert(id, layers.len());
                layers.push(entry.layer);
                compiled.layers.push(entry.compiled);
            }
            edit.changed = previous;
            compiled.contains_camera = layers.iter().any(|layer| layer.kind == "camera");
            for (layer, node) in layers.iter().zip(&mut compiled.layers) {
                node.parent = layer
                    .parent_id
                    .value()
                    .and_then(|id| compiled.layer_indices.get(id))
                    .copied();
            }
        }
    }

    fn validate_parents(
        &self,
        staged: &BTreeMap<usize, CompositionChanges>,
    ) -> Result<(), EvaluationError> {
        if staged.values().any(|edit| edit.order.is_some())
            && self
                .compositions
                .iter()
                .map(|c| c.layers.len())
                .sum::<usize>()
                > self.limits.max_project_layers
        {
            return Err(EvaluationError::InvalidScene(
                "project layer budget exceeded".into(),
            ));
        }
        for (&c, edit) in staged {
            let composition = &self.compositions[c];
            let mut checked = BTreeSet::new();
            let mut visit = |slot: usize| {
                let mut path = BTreeSet::new();
                let mut parent = Some(slot);
                while let Some(index) = parent {
                    if checked.contains(&index) {
                        break;
                    }
                    if !path.insert(index) {
                        return Err(EvaluationError::InvalidScene(
                            "cyclic parent reference".into(),
                        ));
                    }
                    let layer = &self.project.compositions[c].layers[index];
                    let compiled = &composition.layers[index];
                    if layer.parent_id.value().is_some() && compiled.parent.is_none()
                        || layer.kind == "precomposition" && compiled.nested.is_none()
                    {
                        return Err(EvaluationError::InvalidScene(
                            "dangling layer reference".into(),
                        ));
                    }
                    parent = compiled.parent;
                }
                checked.extend(path);
                Ok(())
            };
            if edit.order.is_some() {
                for slot in 0..composition.layers.len() {
                    visit(slot)?;
                }
            } else {
                for id in edit.changed.keys() {
                    visit(composition.layer_indices[id])?;
                }
            }
        }
        Ok(())
    }
}

impl Replacement {
    fn local(layer: &Layer) -> bool {
        matches!(
            layer.kind.as_str(),
            "shape" | "solid" | "null" | "text" | "light" | "camera" | "adjustment"
        ) && layer.source_id.value().is_none()
            && layer.source_composition_id.value().is_none()
            && layer.generator.value().is_none()
            && layer.mesh.value().is_none()
    }

    fn text_changed(old: &Layer, next: &Layer) -> bool {
        old.text != next.text
            || old.text_style != next.text_style
            || old.text_animator != next.text_animator
            || old.size != next.size
            || old.color != next.color
            || old.name != next.name
            || old.motion_blur != next.motion_blur
    }

    fn compatible(old: &Layer, next: &Layer) -> bool {
        old.kind == next.kind
            && old.source_id == next.source_id
            && old.source_composition_id == next.source_composition_id
            && old.mesh == next.mesh
            && old.generator == next.generator
            && (!matches!(old.kind.as_str(), "video" | "image" | "precomposition")
                || old.visible
                || !next.visible)
            && (!matches!(old.kind.as_str(), "audio" | "video")
                || (old.audio_enabled == next.audio_enabled
                    && old.audio == next.audio
                    && old.solo == next.solo
                    && old.in_point == next.in_point
                    && old.out_point == next.out_point
                    && old.time_offset == next.time_offset
                    && old.time_stretch == next.time_stretch
                    && old.time_remap == next.time_remap))
    }
}

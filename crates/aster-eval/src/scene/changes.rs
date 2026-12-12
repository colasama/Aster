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

struct Replacement {
    layer: Layer,
    compiled: CompiledLayer,
}

impl SceneProject {
    /// A document has a fixed resource admission and stable layer slots. Stage replacements
    /// by slot so later validation can see every new parent, independent of message order.
    pub fn apply_layer_changes<T, E: From<EvaluationError>>(
        &mut self,
        changes: Vec<LayerReplacement>,
        max_bytes: usize,
        validate: impl FnOnce(&SceneProject, &BTreeSet<(String, String)>) -> Result<T, E>,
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
        let mut staged = BTreeMap::new();
        let mut text = BTreeSet::new();
        for change in changes {
            let c = self.composition_index(&change.composition_id)?;
            let composition = &self.compositions[c];
            let slot = *composition
                .layer_indices
                .get(&change.id)
                .ok_or_else(|| EvaluationError::InvalidScene("unknown layer".into()))?;
            if composition.layer_indices.len() != composition.layers.len()
                || staged.contains_key(&(c, slot))
            {
                return Err(
                    EvaluationError::InvalidScene("ambiguous layer replacement".into()).into(),
                );
            }
            let old = &self.project.compositions[c].layers[slot];
            let layer: Layer = serde_json::from_str(change.layer.get())
                .map_err(|e| EvaluationError::InvalidScene(e.to_string()))?;
            if layer.id != change.id || !Replacement::compatible(old, &layer) {
                return Err(EvaluationError::InvalidScene(
                    "layer identity or resource admission changed".into(),
                )
                .into());
            }
            if layer.kind == "text"
                && (old.text != layer.text
                    || old.text_style != layer.text_style
                    || old.text_animator != layer.text_animator
                    || old.size != layer.size
                    || old.color != layer.color
                    || old.name != layer.name
                    || old.motion_blur != layer.motion_blur)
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
            if layer.parent_id.value().is_some() && compiled.parent.is_none()
                || layer.kind == "precomposition" && compiled.nested.is_none()
            {
                return Err(
                    EvaluationError::InvalidScene("dangling layer reference".into()).into(),
                );
            }
            compiled.material_id = RenderIdentity::from_document(&change.layer)?;
            compiled.document_bytes = change.layer.get().len();
            bytes = bytes
                .checked_sub(composition.layers[slot].document_bytes)
                .and_then(|n| n.checked_add(compiled.document_bytes))
                .ok_or_else(|| EvaluationError::InvalidScene("scene byte overflow".into()))?;
            staged.insert((c, slot), Replacement { layer, compiled });
        }
        if bytes > max_bytes {
            return Err(EvaluationError::InvalidScene(
                "updated scene exceeds document budget".into(),
            )
            .into());
        }
        let mut checked = BTreeSet::new();
        for &(c, slot) in staged.keys() {
            let mut path = BTreeSet::new();
            let mut parent = Some(slot);
            while let Some(index) = parent {
                if checked.contains(&(c, index)) {
                    break;
                }
                if !path.insert((c, index)) {
                    return Err(
                        EvaluationError::InvalidScene("cyclic parent reference".into()).into(),
                    );
                }
                parent = staged.get(&(c, index)).map_or_else(
                    || self.compositions[c].layers[index].parent,
                    |replacement| replacement.compiled.parent,
                );
            }
            checked.extend(path);
        }
        // Swap under exclusive access. A failed layout/admission leaves the previous slots
        // in place and never publishes a partially installed document.
        self.swap_layers(&mut staged);
        match validate(self, &text) {
            Ok(value) => {
                self.document_bytes = Some(bytes);
                Ok(value)
            }
            Err(error) => {
                self.swap_layers(&mut staged);
                Err(error)
            }
        }
    }

    fn swap_layers(&mut self, staged: &mut BTreeMap<(usize, usize), Replacement>) {
        for (&(c, slot), replacement) in staged {
            std::mem::swap(
                &mut self.project.compositions[c].layers[slot],
                &mut replacement.layer,
            );
            std::mem::swap(
                &mut self.compositions[c].layers[slot],
                &mut replacement.compiled,
            );
        }
    }
}

impl Replacement {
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

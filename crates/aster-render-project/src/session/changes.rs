use super::{NativeProjectSession, ProjectFrameSettings};
use crate::{NativeTextCaretLayout, ProjectRenderError, text_units::NativeTextUnits};
use aster_eval::{FramePlanRequest, LayerOrder, LayerReplacement};
use serde::Deserialize;
use sha2::{Digest, Sha256};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreviewChanges {
    layers: Vec<LayerReplacement>,
    #[serde(default)]
    orders: Vec<LayerOrder>,
    editing_layer_id: Option<String>,
    selected_layer_id: Option<String>,
}

pub struct PreviewUpdate {
    pub runtime_sha256: String,
    pub caret_layout: Option<NativeTextCaretLayout>,
}

impl NativeProjectSession {
    pub fn apply_preview_changes(
        &mut self,
        frame: &mut FramePlanRequest,
        settings: &mut ProjectFrameSettings,
        revision: u64,
        payload: &[u8],
    ) -> Result<PreviewUpdate, ProjectRenderError> {
        if self.pending.is_some() || self.poisoned || revision > 9_007_199_254_740_991 {
            return Err(ProjectRenderError::Invalid(
                "invalid preview update address".into(),
            ));
        }
        let changes: PreviewChanges = serde_json::from_slice(payload)?;
        let document = &mut self.files.document;
        let runtime_sha256 = format!(
            "{:x}",
            Sha256::new()
                .chain_update(&document.runtime_sha256)
                .chain_update(payload)
                .finalize()
        );
        let resources = &mut settings.resources;
        let surface_revision = resources
            .surface
            .revision
            .checked_add(1)
            .ok_or_else(|| ProjectRenderError::Invalid("surface revision exhausted".into()))?;
        let editing = changes.editing_layer_id.as_deref();
        let root = &frame.composition_id;
        let caret_layout = document.scene.apply_layer_changes(
            changes.layers,
            changes.orders,
            document.limits.render_project_input_bytes,
            |scene, dirty| -> Result<_, ProjectRenderError> {
                let Some(engine) = self.text.as_mut() else {
                    if !dirty.is_empty() {
                        return Err(ProjectRenderError::Invalid(
                            "first text layer requires font admission".into(),
                        ));
                    }
                    return Ok(None);
                };
                let mut caret = None;
                let mut layouts = Vec::new();
                for (composition, id) in dirty {
                    let Ok(layer) = scene.layer(composition, id) else {
                        layouts.push((composition, id, None));
                        continue;
                    };
                    let layout = engine.layout_layer(layer, &resources.locale)?;
                    if composition == root && editing == Some(id.as_str()) {
                        caret = NativeTextCaretLayout::from_layout(layer, &layout)?;
                    }
                    let motion = layer.motion_blur.value() == Some(&true)
                        && layer.text_animator.value().is_some_and(|a| a.enabled);
                    let units = motion
                        .then(|| NativeTextUnits::layout(&layout))
                        .transpose()?;
                    layouts.push((composition, id, units));
                }
                if let Some(id) = editing
                    && !dirty.contains(&(root.clone(), id.to_owned()))
                    && let Ok(layer) = scene.layer(root, id)
                    && layer.kind == "text"
                {
                    caret = NativeTextCaretLayout::from_layout(
                        layer,
                        &engine.layout_layer(layer, &resources.locale)?,
                    )?;
                }
                // All fallible shaping has completed. Retain recipes for unaffected layers.
                for (composition, id, units) in layouts {
                    if let Some(units) = units {
                        resources
                            .layouts
                            .entry(composition.clone())
                            .or_default()
                            .insert(id.clone(), units);
                    } else if let Some(entries) = resources.layouts.get_mut(composition) {
                        entries.remove(id);
                    }
                }
                engine.advance_revision(&runtime_sha256, dirty);
                Ok(caret)
            },
        )?;
        document.runtime_sha256.clone_from(&runtime_sha256);
        frame.project_revision = revision;
        resources.surface.revision = surface_revision;
        settings.selected_layer_id = changes.selected_layer_id;
        Ok(PreviewUpdate {
            runtime_sha256,
            caret_layout,
        })
    }
}

use super::{NativeProjectSession, ProjectRenderError};
use aster_text::TextDirection;
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTextCaretLayout {
    layer_id: String,
    text: String,
    lines: Vec<CaretLine>,
}

#[derive(Clone, Debug, Serialize)]
struct CaretLine {
    start: u32,
    end: u32,
    x: f32,
    y: f32,
    spans: Vec<(u32, u32, f32, f32)>,
}

impl NativeProjectSession {
    /// Expose only edit coordinates from the currently admitted project and selected text layer.
    pub fn text_caret_layout(
        &mut self,
        composition: &str,
        selected_layer_id: Option<&str>,
        locale: &str,
    ) -> Result<Option<NativeTextCaretLayout>, ProjectRenderError> {
        let (Some(engine), Some(id)) = (&mut self.text, selected_layer_id) else {
            return Ok(None);
        };
        let Ok(layer) = self.files.document.scene.layer(composition, id) else {
            return Ok(None);
        };
        if layer.kind != "text" {
            return Ok(None);
        }
        NativeTextCaretLayout::from_layout(layer, &engine.layout_layer(layer, locale)?)
    }
}

impl NativeTextCaretLayout {
    pub(super) fn from_layout(
        layer: &aster_types::editor::Layer,
        layout: &aster_text::TextLayoutResult,
    ) -> Result<Option<Self>, ProjectRenderError> {
        let result = NativeTextCaretLayout {
            layer_id: layer.id.clone(),
            text: layer.text.value().cloned().unwrap_or_default(),
            lines: layout
                .lines
                .iter()
                .map(|line| CaretLine {
                    start: line.source_start,
                    end: line.source_start + line.text.encode_utf16().count() as u32,
                    x: line.origin[0] as f32,
                    y: line.origin[1] as f32,
                    spans: line.caret_spans(TextDirection::LeftToRight),
                })
                .collect(),
        };
        if serde_json::to_vec(&result)?.len() > 1_800_000 {
            return Ok(None);
        }
        Ok(Some(result))
    }
}

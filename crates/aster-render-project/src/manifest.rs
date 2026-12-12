use crate::{
    NativeProjectDocument, NativeProjectGenerators, ProjectRenderError, TextFontEvidence,
    text_fonts::ProjectTextFonts, text_style::ProjectTextStyle,
};
use aster_project::{MediaSourceReader, ProjectMediaPayload};
use aster_render_ir::ColorPipeline;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
};

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenderManifest {
    schema_version: u32,
    renderer_version: String,
    project_sha256: String,
    composition: String,
    color_pipeline: ColorPipeline,
    locale: String,
    clocks: BTreeMap<String, aster_types::editor::FrameRate>,
    media: BTreeMap<String, Vec<Media>>,
    fonts: BTreeMap<String, BTreeMap<String, Vec<TextFontEvidence>>>,
    plugins: BTreeMap<String, Plugin>,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Media {
    frame: Option<i64>,
    sha256: String,
    bytes: u64,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Plugin {
    node_type: String,
    runtime_key: String,
    shader_sha256: String,
}

impl RenderManifest {
    /// Record physical font faces and generator programs, never machine-local paths.
    pub fn capture(
        document: &NativeProjectDocument,
        composition: &str,
        locale: &str,
        plugins: &[PathBuf],
    ) -> Result<Self, ProjectRenderError> {
        let mut installed = BTreeMap::new();
        for (definition, program) in NativeProjectGenerators::load_installed(
            plugins,
            locale,
            &Default::default(),
            &document.limits.bundle,
        )? {
            installed.insert(
                definition.plugin_id,
                Plugin {
                    node_type: definition.node_type,
                    runtime_key: program.runtime_key,
                    shader_sha256: format!(
                        "{:x}",
                        Sha256::digest(serde_json::to_vec(&program.shader_sources)?)
                    ),
                },
            );
        }
        let mut manifest = Self {
            schema_version: 1,
            renderer_version: env!("CARGO_PKG_VERSION").to_owned(),
            project_sha256: document.authored_sha256.clone(),
            composition: composition.to_owned(),
            color_pipeline: ColorPipeline::LinearHdrToSrgbDisplay,
            locale: locale.to_owned(),
            clocks: BTreeMap::new(),
            media: BTreeMap::new(),
            fonts: BTreeMap::new(),
            plugins: BTreeMap::new(),
        };
        let mut fonts = ProjectTextFonts::new(
            document,
            ProjectTextFonts::discover(document, &Default::default(), Default::default())?,
        )?;
        let mut sources = BTreeSet::new();
        let mut pending = vec![composition.to_owned()];
        while let Some(id) = pending.pop() {
            if manifest.clocks.contains_key(&id) {
                continue;
            }
            let scene = document.scene.composition(&id)?;
            manifest.clocks.insert(id.clone(), scene.frame_rate.clone());
            for layer in &scene.layers {
                if let Some(source) = layer.source_id.value() {
                    sources.insert(source.clone());
                }
                if let Some(child) = layer.source_composition_id.value() {
                    pending.push(child.clone());
                }
                if layer.kind == "text" {
                    let chain = fonts.resolve(&ProjectTextStyle::from_layer(layer)?, locale)?;
                    manifest.fonts.entry(id.clone()).or_default().insert(
                        layer.id.clone(),
                        chain
                            .selections
                            .iter()
                            .map(TextFontEvidence::from)
                            .collect(),
                    );
                }
                if let Some(generator) = layer.generator.value() {
                    let key = &generator.plugin_id;
                    if !manifest.plugins.contains_key(key) {
                        let plugin = if key == "org.aster.builtin.particles" {
                            let contract = include_bytes!("bundled-particles.json");
                            Plugin {
                                node_type: "particle_system".to_owned(),
                                runtime_key: "builtin".to_owned(),
                                shader_sha256: format!("{:x}", Sha256::digest(contract)),
                            }
                        } else {
                            installed.remove(key).ok_or_else(|| {
                                ProjectRenderError::Invalid(format!(
                                    "layer {id}/{} needs approved plugin {key}",
                                    layer.id
                                ))
                            })?
                        };
                        manifest.plugins.insert(key.clone(), plugin);
                    }
                    if manifest.plugins[key].node_type != generator.node_type {
                        return Err(ProjectRenderError::Invalid(format!(
                            "generator {key} does not supply {}",
                            generator.node_type
                        )));
                    }
                }
            }
        }
        let mut reader = MediaSourceReader::new(&document.root, document.limits.sources.clone())?;
        for id in sources {
            let binding = document
                .catalog
                .bind(&id)
                .map_err(|e| ProjectRenderError::Invalid(format!("source {id}: {e}")))?;
            let mut entries = Vec::new();
            let mut inspect = |frame| -> Result<(), ProjectRenderError> {
                let snapshot = binding
                    .inspect(
                        &mut reader,
                        frame,
                        document.limits.sources.project_media_source_bytes,
                    )
                    .map_err(|e| ProjectRenderError::Invalid(format!("source {id}: {e}")))?;
                entries.push(Media {
                    frame,
                    sha256: snapshot.sha256,
                    bytes: snapshot.byte_length,
                });
                Ok(())
            };
            if let Some(ProjectMediaPayload::ImageSequence(sequence)) = binding.payload.as_deref() {
                for frame in &sequence.frames {
                    inspect(Some(frame.frame))?;
                }
            } else {
                inspect(None)?;
            }
            manifest.media.insert(id, entries);
        }
        Ok(manifest)
    }

    pub fn verify(&self, actual: &Self) -> Result<(), ProjectRenderError> {
        if self == actual {
            return Ok(());
        }
        for (scene, layers) in &self.fonts {
            for (layer, faces) in layers {
                if actual.fonts.get(scene).and_then(|items| items.get(layer)) != Some(faces) {
                    return Err(ProjectRenderError::Invalid(format!(
                        "font chain differs for {scene}/{layer}"
                    )));
                }
            }
        }
        for (id, media) in &self.media {
            if actual.media.get(id) != Some(media) {
                return Err(ProjectRenderError::Invalid(format!(
                    "media differs for source {id}"
                )));
            }
        }
        for (id, plugin) in &self.plugins {
            if actual.plugins.get(id) != Some(plugin) {
                return Err(ProjectRenderError::Invalid(format!("plugin {id} changed")));
            }
        }
        Err(ProjectRenderError::Invalid(
            "frozen project or renderer configuration differs".to_owned(),
        ))
    }
}

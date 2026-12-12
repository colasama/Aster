use std::sync::{Arc, Mutex};

use aster_types::editor::ProjectFont;
use sha2::{Digest, Sha256};

use crate::{
    FontCatalog, FontCatalogConfig, FontCatalogError, FontFaceId, FontFaceMetadata, FontId,
    FontRequest, FontSelection, LoadedFont, ProjectFontConfig,
    project_font_input::ProjectFontInput, woff::WoffDecoder,
};

#[derive(Clone, Debug, PartialEq)]
pub enum ProjectFontResolution {
    Native {
        font_id: String,
        revision: [u8; 32],
        selection: FontSelection,
    },
    Platform(FontSelection),
    Missing,
}

struct EmbeddedFace {
    id: String,
    family_key: String,
    range: [f32; 2],
    faces: Vec<FontFaceId>,
}

/// Immutable collections are built completely before replacing the active font set.
pub struct ProjectFontSet {
    config: ProjectFontConfig,
    pub(crate) catalog: FontCatalog,
    faces: Vec<EmbeddedFace>,
    revision: [u8; 32],
}

impl ProjectFontSet {
    pub fn new(config: ProjectFontConfig) -> Result<Self, FontCatalogError> {
        Self::build(config, &[])
    }

    /// Keep only the latest decoded embedded set. Individual sessions pin older
    /// sets independently; changing non-font project properties never decodes again.
    pub fn shared(fonts: &[ProjectFont]) -> Result<Arc<Self>, FontCatalogError> {
        static CURRENT: Mutex<Option<([u8; 32], Arc<ProjectFontSet>)>> = Mutex::new(None);
        if fonts.is_empty() {
            return Self::new(ProjectFontConfig::default()).map(Arc::new);
        }
        let mut hash = Sha256::new();
        serde_json::to_writer(&mut hash, fonts)
            .map_err(|_| FontCatalogError::Invalid("invalid embedded font descriptors"))?;
        let digest = hash.finalize().into();
        let mut current = CURRENT
            .lock()
            .map_err(|_| FontCatalogError::Invalid("embedded font cache lock"))?;
        if let Some((key, set)) = current.as_ref()
            && *key == digest
        {
            return Ok(Arc::clone(set));
        }
        let set = Arc::new(Self::build(ProjectFontConfig::default(), fonts)?);
        *current = Some((digest, Arc::clone(&set)));
        Ok(set)
    }

    pub fn replace(&mut self, fonts: &[ProjectFont]) -> Result<bool, FontCatalogError> {
        let pending = Self::build(self.config.clone(), fonts)?;
        if pending.revision == self.revision {
            return Ok(false);
        }
        *self = pending;
        Ok(true)
    }

    pub fn revision(&self) -> [u8; 32] {
        self.revision
    }

    pub fn face(&self, id: FontFaceId) -> Option<(&FontFaceMetadata, LoadedFont)> {
        self.catalog.face(id)
    }

    fn build(config: ProjectFontConfig, fonts: &[ProjectFont]) -> Result<Self, FontCatalogError> {
        let inputs = ProjectFontInput::validate(fonts, &config)?;
        let mut catalog = FontCatalog::new(FontCatalogConfig {
            max_catalog_bytes: config.max_decoded_project_font_bytes as u64,
            max_catalog_faces: config.max_project_fonts.min(32) * 32,
            ..Default::default()
        })?;
        let mut revision = Sha256::new();
        revision.update(b"aster-project-fonts-v1");
        let mut faces = Vec::with_capacity(inputs.len());
        let mut decoded_bytes = 0_usize;
        for input in inputs {
            let family_key = FontFaceMetadata::family_key(&input.family, 160)?;
            for bytes in [input.id.as_bytes(), input.family.as_bytes(), &input.bytes] {
                revision.update((bytes.len() as u64).to_le_bytes());
                revision.update(bytes);
            }
            for weight in input.range {
                revision.update(weight.to_le_bytes());
            }
            revision.update(input.weight.to_le_bytes());
            let remaining = config
                .max_decoded_project_font_bytes
                .saturating_sub(decoded_bytes);
            let data = match input.bytes.get(..4) {
                Some(b"wOFF") => {
                    WoffDecoder::decode(&input.bytes, remaining, config.max_project_font_tables)?
                }
                Some(b"wOF2") => WoffDecoder::decode_woff2(
                    &input.bytes,
                    remaining,
                    config.max_project_font_tables,
                )?,
                _ => input.bytes,
            };
            if data.len() > remaining {
                return Err(FontCatalogError::Limit("decoded project font bytes"));
            }
            decoded_bytes += data.len();
            let sha256: [u8; 32] = Sha256::digest(&data).into();
            let mut prefix = [0; 8];
            prefix.copy_from_slice(&sha256[..8]);
            let ids = catalog.insert_authenticated(LoadedFont {
                id: FontId(u64::from_le_bytes(prefix)),
                sha256,
                data: Arc::from(data),
            })?;
            faces.push(EmbeddedFace {
                id: input.id,
                family_key,
                range: input.range,
                faces: ids,
            });
        }
        Ok(Self {
            config,
            catalog,
            faces,
            revision: revision.finalize().into(),
        })
    }

    pub fn resolve(
        &self,
        request: &FontRequest,
        platform: &FontCatalog,
    ) -> Result<ProjectFontResolution, FontCatalogError> {
        if !request.is_valid_for(&self.catalog) {
            return Err(FontCatalogError::Invalid("invalid project font request"));
        }
        for family in &request.families {
            let key = FontFaceMetadata::family_key(family, self.catalog.config.max_name_chars)?;
            let candidate = self
                .faces
                .iter()
                .enumerate()
                .filter(|(_, face)| face.family_key == key)
                .min_by_key(|(index, face)| {
                    let weight = request.weight.clamp(face.range[0], face.range[1]);
                    (request.weight_rank(weight), std::cmp::Reverse(*index))
                });
            if let Some((_, face)) = candidate {
                let declared = FontRequest {
                    families: vec![family.clone()],
                    weight: request.weight.clamp(face.range[0], face.range[1]),
                    width_percent: request.width_percent,
                    style: request.style,
                };
                let selection = face
                    .faces
                    .iter()
                    .filter_map(|id| self.catalog.faces.get(id))
                    .map(|metadata| FontSelection::for_face(metadata, family, &declared))
                    .min_by_key(|selection| selection.rank(&declared))
                    .ok_or(FontCatalogError::Invalid("embedded font has no face"))?;
                return Ok(ProjectFontResolution::Native {
                    font_id: face.id.clone(),
                    revision: self.revision,
                    selection,
                });
            }
            if let Some(selection) = platform.select_family(family, request)? {
                return Ok(ProjectFontResolution::Platform(selection));
            }
        }
        Ok(ProjectFontResolution::Missing)
    }
}

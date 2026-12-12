use std::collections::BTreeSet;

use fontique::SourceKind;
use read_fonts::TableProvider;
use serde::Serialize;
use skrifa::{FontRef, MetadataProvider, string::StringId};

use crate::{FontCatalog, FontCatalogConfig, FontCatalogError, FontContainer, FontDiscoveryConfig};

#[derive(Serialize, Eq, PartialEq, Ord, PartialOrd)]
#[serde(rename_all = "camelCase")]
struct SystemFont {
    family: String,
    full_name: String,
    postscript_name: String,
    style: String,
}

/// The picker lists canonical families. Availability checks also accept names
/// registered as aliases in the same platform index used for rendering.
#[derive(Serialize)]
pub struct SystemFontInventory {
    generation: u64,
    fonts: BTreeSet<SystemFont>,
    names: BTreeSet<String>,
}

impl SystemFontInventory {
    /// The desktop main process holds the last returned inventory. A generation
    /// hit avoids enumeration, opening any files, or serializing the font list.
    pub fn refresh(known_generation: Option<u64>) -> Result<Option<Self>, FontCatalogError> {
        if known_generation == Some(FontCatalog::poll_platform_changes()) {
            return Ok(None);
        }
        let discovery = FontDiscoveryConfig::default();
        let limits = FontCatalogConfig::default();
        let catalog = FontCatalog::platform(&discovery, limits.clone())?;
        let platform = catalog
            .platform
            .ok_or(FontCatalogError::Invalid("system font index absent"))?;
        let mut index = platform
            .index
            .lock()
            .map_err(|_| FontCatalogError::Invalid("font index lock"))?;
        let mut fonts = BTreeSet::new();
        let mut available = BTreeSet::new();
        let families: Vec<_> = index
            .collection
            .family_ids()
            .take(limits.max_catalog_family_names + 1)
            .collect();
        if families.len() > limits.max_catalog_family_names {
            return Err(FontCatalogError::Limit("system font families"));
        }
        for id in families {
            let Some(family) = index.collection.family(id) else {
                continue;
            };
            if !Self::valid_name(family.name(), &limits) {
                continue;
            }
            for font in family.fonts() {
                let SourceKind::Path(path) = font.source().kind() else {
                    continue;
                };
                if FontContainer::from_path(path).is_none()
                    || !path.symlink_metadata().is_ok_and(|metadata| {
                        metadata.is_file() && metadata.len() <= discovery.max_font_bytes
                    })
                {
                    continue;
                }
                // Fontique maps the file for this iteration only. Read the name
                // table directly without admitting bytes into the glyph cache.
                let Some(data) = font.load(None) else {
                    continue;
                };
                let Ok(face) = FontRef::from_index(data.as_ref(), font.index()) else {
                    continue;
                };
                if !face
                    .name()
                    .is_ok_and(|name| name.name_record().len() <= limits.max_name_records)
                {
                    continue;
                }
                let name = |tag| {
                    let value: String = face
                        .localized_strings(tag)
                        .english_or_first()?
                        .chars()
                        .take(limits.max_name_chars + 1)
                        .collect();
                    Self::valid_name(&value, &limits).then_some(value)
                };
                let Some(postscript_name) = name(StringId::POSTSCRIPT_NAME) else {
                    continue;
                };
                let full_name =
                    name(StringId::FULL_NAME).unwrap_or_else(|| postscript_name.clone());
                let style = name(StringId::TYPOGRAPHIC_SUBFAMILY_NAME)
                    .or_else(|| name(StringId::SUBFAMILY_NAME))
                    .unwrap_or_else(|| "Regular".to_owned());
                available.insert(id);
                // Keep macOS private UI faces out of the picker. Existing projects
                // can still query their aliases against the renderer's index.
                if cfg!(target_os = "macos") && family.name().starts_with('.') {
                    continue;
                }
                fonts.insert(SystemFont {
                    family: family.name().to_owned(),
                    full_name,
                    postscript_name,
                    style,
                });
                if fonts.len() > limits.max_catalog_faces {
                    return Err(FontCatalogError::Limit("system font inventory"));
                }
            }
        }
        let mut names: BTreeSet<_> = index
            .collection
            .family_names()
            .filter(|name| Self::valid_name(name, &limits))
            .take(limits.max_catalog_family_names + 1)
            .map(str::to_owned)
            .collect();
        if names.len() > limits.max_catalog_family_names {
            return Err(FontCatalogError::Limit("system font aliases"));
        }
        names.retain(|name| {
            index
                .collection
                .family_id(name)
                .is_some_and(|id| available.contains(&id))
        });
        Ok(Some(Self {
            generation: index.generation,
            fonts,
            names,
        }))
    }

    fn valid_name(value: &str, limits: &FontCatalogConfig) -> bool {
        !value.trim().is_empty()
            && !value.chars().any(char::is_control)
            && value.chars().count() <= limits.max_name_chars
    }
}

mod inventory;

pub use inventory::SystemFontInventory;

use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::SystemTime,
};

use fontique::{Collection, FamilyId, FontWeight, FontWidth, GenericFamily, SourceKind};

use crate::{
    FontCatalog, FontCatalogConfig, FontCatalogError, FontContainer, FontDiscoveryConfig,
    FontFaceId, FontFile, FontRequest, FontSelection, FontStyle, LoadedFont,
};

struct CachedFile {
    path: PathBuf,
    modified: SystemTime,
    font: LoadedFont,
}

/// One system metadata index and bounded byte cache per installed font generation.
/// Superseded generations survive only while an open session still references them.
pub(crate) struct PlatformFonts {
    discovery: FontDiscoveryConfig,
    index: Arc<Mutex<SystemIndex>>,
}

struct SystemIndex {
    generation: u64,
    collection: Collection,
    files: VecDeque<CachedFile>,
    bytes: u64,
}

impl FontCatalog {
    pub fn platform(
        discovery: &FontDiscoveryConfig,
        config: FontCatalogConfig,
    ) -> Result<Self, FontCatalogError> {
        static CURRENT: Mutex<Option<Arc<Mutex<SystemIndex>>>> = Mutex::new(None);
        let mut catalog = Self::new(config)?;
        if discovery.max_discovery_files == 0 || discovery.max_font_bytes == 0 {
            return Err(FontCatalogError::Invalid("invalid system discovery limits"));
        }
        let mut current = CURRENT
            .lock()
            .map_err(|_| FontCatalogError::Invalid("font manager lock"))?;
        let generation = Self::platform_generation();
        if !current.as_ref().is_some_and(|index| {
            index
                .lock()
                .is_ok_and(|index| index.generation == generation)
        }) {
            *current = Some(Arc::new(Mutex::new(SystemIndex {
                generation,
                collection: {
                    let mut collection = Collection::new(Default::default());
                    // Minimal Linux installations can have fonts without Fontconfig.
                    if collection.family_ids().next().is_none() {
                        let files = discovery
                            .discover(
                                FontDiscoveryConfig::platform_roots(),
                                discovery.max_discovery_files,
                            )
                            .map_err(|_| {
                                FontCatalogError::Invalid("cannot enumerate installed fonts")
                            })?;
                        collection.load_fonts_from_paths(files.into_iter().map(|file| file.path));
                    }
                    collection
                },
                files: VecDeque::new(),
                bytes: 0,
            })));
        }
        catalog.platform = current.as_ref().map(|index| PlatformFonts {
            discovery: discovery.clone(),
            index: Arc::clone(index),
        });
        Ok(catalog)
    }

    /// Detach the live index once all selected bytes are pinned in this catalog.
    pub fn freeze(&mut self) -> Result<(), FontCatalogError> {
        if let Some(platform) = &self.platform {
            let index = platform
                .index
                .lock()
                .map_err(|_| FontCatalogError::Invalid("font index lock"))?;
            if index.generation != Self::platform_generation() {
                return Err(FontCatalogError::Invalid(
                    "system fonts changed during export admission",
                ));
            }
        }
        self.platform = None;
        Ok(())
    }

    pub(crate) fn platform_family(
        &mut self,
        request: &FontRequest,
        family: &str,
        generic: Option<GenericFamily>,
    ) -> Result<Option<FontSelection>, FontCatalogError> {
        let Some(platform) = &self.platform else {
            return self.select_family(family, request);
        };
        let mut index = platform
            .index
            .lock()
            .map_err(|_| FontCatalogError::Invalid("font index lock"))?;
        let id = if let Some(generic) = generic {
            index.generic(generic)
        } else {
            index.collection.family_id(family)
        };
        let Some(info) = id.and_then(|id| index.collection.family(id)) else {
            return Ok(None);
        };
        let style = match request.style {
            FontStyle::Normal => fontique::FontStyle::Normal,
            FontStyle::Italic => fontique::FontStyle::Italic,
            FontStyle::Oblique => fontique::FontStyle::Oblique(None),
        };
        let Some(font) = info.match_font(
            FontWidth::from_percentage(request.width_percent),
            style,
            FontWeight::new(request.weight),
            false,
        ) else {
            return Ok(None);
        };
        let SourceKind::Path(path) = font.source().kind() else {
            return Ok(None);
        };
        let Some(bytes) = index.load(path, &platform.discovery) else {
            return Ok(None);
        };
        let id = FontFaceId {
            sha256: bytes.sha256,
            index: font.index(),
        };
        drop(index);
        if !self.faces.contains_key(&id) {
            if self.statistics().0 >= platform.discovery.max_discovery_files {
                return Err(FontCatalogError::Limit("system font files"));
            }
            // Unreadable installed fonts are skipped. Project fonts are always validated
            // separately so a broken embedded alias cannot silently change the artwork.
            match self.insert_authenticated(bytes) {
                Ok(_) => {}
                Err(err @ FontCatalogError::Limit(_)) => return Err(err),
                Err(_) => return Ok(None),
            }
        }
        Ok(self
            .faces
            .get(&id)
            .map(|face| FontSelection::for_face(face, info.name(), request)))
    }

    pub(crate) fn fallback_family(&self, key: fontique::FallbackKey) -> Option<String> {
        let mut index = self.platform.as_ref()?.index.lock().ok()?;
        let id = index.collection.fallback_families(key).next()?;
        index.collection.family_name(id).map(str::to_owned)
    }
}

impl SystemIndex {
    fn generic(&mut self, family: GenericFamily) -> Option<FamilyId> {
        let generic = match family {
            GenericFamily::UiMonospace => GenericFamily::Monospace,
            GenericFamily::UiSerif => GenericFamily::Serif,
            GenericFamily::UiSansSerif | GenericFamily::UiRounded => GenericFamily::SystemUi,
            other => other,
        };
        let primary = self.collection.generic_families(generic).next();
        primary.or_else(|| {
            let alternates: &[&str] = match generic {
                GenericFamily::Serif => &["Times New Roman", "Liberation Serif", "DejaVu Serif"],
                GenericFamily::Monospace => &["Consolas", "Menlo", "DejaVu Sans Mono"],
                GenericFamily::Emoji => {
                    &["Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"]
                }
                GenericFamily::FangSong => &["FangSong", "STFangsong"],
                _ => &[
                    "Arial",
                    "Helvetica",
                    "Liberation Sans",
                    "DejaVu Sans",
                    "Noto Sans",
                ],
            };
            alternates
                .iter()
                .find_map(|name| self.collection.family_id(name))
        })
    }

    fn load(&mut self, path: &Path, discovery: &FontDiscoveryConfig) -> Option<LoadedFont> {
        let metadata = path.symlink_metadata().ok()?;
        if !metadata.is_file() || metadata.len() > discovery.max_font_bytes {
            return None;
        }
        let modified = metadata.modified().ok()?;
        if let Some(index) = self.files.iter().position(|entry| entry.path == path) {
            let cached = self.files.remove(index)?;
            if cached.modified == modified && cached.font.data.len() as u64 == metadata.len() {
                let bytes = cached.font.clone();
                self.files.push_front(cached);
                return Some(bytes);
            }
            self.bytes -= cached.font.data.len() as u64;
        }
        let file = FontFile {
            path: path.to_owned(),
            container: FontContainer::from_path(path)?,
            bytes: metadata.len(),
        };
        let font = file.load(discovery).ok()?;
        let limits = FontCatalogConfig::default();
        let size = font.data.len() as u64;
        if size <= limits.max_catalog_bytes {
            while self.bytes + size > limits.max_catalog_bytes
                || self.files.len() >= limits.max_catalog_faces
            {
                let removed = self.files.pop_back()?;
                self.bytes -= removed.font.data.len() as u64;
            }
            self.bytes += size;
            self.files.push_front(CachedFile {
                path: file.path,
                modified,
                font: font.clone(),
            });
        }
        Some(font)
    }
}

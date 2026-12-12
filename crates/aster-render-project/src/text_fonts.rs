use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, sync::Arc};

use aster_text::{
    FontCatalog, FontCatalogConfig, FontDiscoveryConfig, FontRequest, FontSelection, FontStyle,
    NativeFont, ProjectFontSet,
};

use crate::{NativeProjectDocument, ProjectRenderError, text_style::ProjectTextStyle};

pub(crate) struct TextFontChain {
    pub fonts: Vec<NativeFont>,
    pub selections: Vec<FontSelection>,
}

pub(crate) struct ProjectTextFonts {
    embedded: Arc<ProjectFontSet>,
    platform: FontCatalog,
    requests: BTreeMap<[u8; 32], usize>,
    request_limit: usize,
    chains: Vec<TextFontChain>,
    frozen: bool,
}

impl ProjectTextFonts {
    pub fn new(
        document: &NativeProjectDocument,
        platform: FontCatalog,
    ) -> Result<Self, ProjectRenderError> {
        Ok(Self {
            embedded: ProjectFontSet::shared(document.scene.text_sources().1)?,
            platform,
            requests: BTreeMap::new(),
            request_limit: document.limits.scene.max_project_layers,
            chains: Vec::new(),
            frozen: false,
        })
    }

    pub fn discover(
        document: &NativeProjectDocument,
        discovery: &FontDiscoveryConfig,
        config: FontCatalogConfig,
    ) -> Result<FontCatalog, ProjectRenderError> {
        if document.scene.text_sources().0.is_empty() {
            return Ok(FontCatalog::new(config)?);
        }
        Ok(FontCatalog::platform(discovery, config)?)
    }

    /// Pin every layer's actual bytes, including later compositions, before export starts.
    pub fn freeze(
        &mut self,
        document: &NativeProjectDocument,
        locale: &str,
    ) -> Result<(), ProjectRenderError> {
        for layer in document.scene.text_sources().0 {
            self.resolve(&ProjectTextStyle::from_layer(layer)?, locale)?;
        }
        self.platform.freeze()?;
        self.frozen = true;
        Ok(())
    }

    pub fn resolve(
        &mut self,
        style: &ProjectTextStyle,
        locale: &str,
    ) -> Result<&TextFontChain, ProjectRenderError> {
        // Coverage depends on every grapheme. Hash the whole request without keeping
        // a copy of each intermediate text draft for the lifetime of the session.
        let mut digest = Sha256::new();
        serde_json::to_writer(
            &mut digest,
            &(
                &style.families,
                style.weight,
                &style.italic,
                &style.text,
                locale,
            ),
        )?;
        let key: [u8; 32] = digest.finalize().into();
        let index = if let Some(index) = self.requests.get(&key) {
            *index
        } else {
            if self.frozen {
                return Err(ProjectRenderError::Invalid(
                    "font request differs from frozen export".into(),
                ));
            }
            let request = FontRequest {
                families: style
                    .families
                    .iter()
                    .map(|family| family.name.clone())
                    .collect(),
                weight: style.weight,
                width_percent: 100.,
                style: style.font_style().unwrap_or(FontStyle::Normal),
            };
            let quoted: Vec<_> = style.families.iter().map(|family| family.quoted).collect();
            let selections = self.embedded.select_chain(
                &mut self.platform,
                &request,
                &quoted,
                &style.text,
                locale,
            )?;
            // Many subtitle layers can share one physical chain even though their
            // text differs and therefore needs a separate coverage check.
            let index = if let Some(index) = self
                .chains
                .iter()
                .position(|chain| chain.selections == selections)
            {
                index
            } else {
                if self.chains.len() >= 256 {
                    return Err(ProjectRenderError::Invalid(
                        "text font chain cache exceeds budget".into(),
                    ));
                }
                let fonts = selections
                    .iter()
                    .map(|selection| self.embedded.native_font(&self.platform, selection))
                    .collect::<Result<_, _>>()?;
                self.chains.push(TextFontChain { fonts, selections });
                self.chains.len() - 1
            };
            // Evict one draft without flushing unrelated layers. Export admission
            // resolves at most one request per layer and rejects misses once frozen.
            if self.requests.len() >= self.request_limit {
                self.requests.pop_first();
            }
            self.requests.insert(key, index);
            index
        };
        self.chains
            .get(index)
            .ok_or_else(|| ProjectRenderError::Invalid("text font chain absent".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::ProjectTextStyle;

    #[test]
    fn literal_generic_names_and_ecma_whitespace_stay_distinct()
    -> Result<(), Box<dyn std::error::Error>> {
        let names = ProjectTextStyle::families(
            "\u{feff}'serif', serif, FangSong, \"Brand, Display\", Noto\u{feff}Serif, Name\u{85}Face",
        )?;
        assert_eq!(
            names.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
            vec![
                "serif",
                "serif",
                "FangSong",
                "Brand, Display",
                "Noto Serif",
                "Name\u{85}Face"
            ]
        );
        assert!(names[0].quoted);
        assert!(!names[1].quoted);
        Ok(())
    }
}

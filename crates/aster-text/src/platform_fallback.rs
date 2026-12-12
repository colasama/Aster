use std::collections::BTreeSet;

use fontique::{FallbackKey, GenericFamily, Language};
use icu_properties::{
    CodePointMapData, CodePointSetData, PropertyNamesShort,
    props::{DefaultIgnorableCodePoint, EmojiPresentation, Script},
};
use icu_segmenter::GraphemeClusterSegmenter;
use skrifa::MetadataProvider;

use crate::{
    FontCatalog, FontCatalogError, FontRequest, FontSelection, NativeFont, ProjectFontResolution,
    ProjectFontSet, TextShapeConfig, TextShapeError,
};

struct Coverage<'a> {
    missing: Vec<&'a str>,
    selections: Vec<FontSelection>,
    limit: usize,
}

impl Coverage<'_> {
    fn append(
        &mut self,
        catalog: &FontCatalog,
        selection: FontSelection,
    ) -> Result<(), FontCatalogError> {
        if self.selections.len() >= self.limit
            || self
                .selections
                .iter()
                .any(|s| s.face == selection.face && s.variations == selection.variations)
        {
            return Ok(());
        }
        let (_, bytes) = catalog
            .face(selection.face)
            .ok_or(FontCatalogError::Invalid("missing selected face"))?;
        let face = skrifa::FontRef::from_index(&bytes.data, selection.face.index)?;
        let charmap = face.charmap();
        let ignorable = CodePointSetData::new::<DefaultIgnorableCodePoint>();
        self.missing.retain(|cluster| {
            cluster
                .chars()
                .any(|ch| !ch.is_control() && !ignorable.contains(ch) && charmap.map(ch).is_none())
        });
        self.selections.push(selection);
        Ok(())
    }
}

impl ProjectFontSet {
    /// Parse generic names only where CSS left them unquoted. Embedded aliases take
    /// priority over installed named families. Fallback considers whole grapheme clusters.
    pub fn select_chain(
        &self,
        platform: &mut FontCatalog,
        request: &FontRequest,
        quoted: &[bool],
        text: &str,
        locale: &str,
    ) -> Result<Vec<FontSelection>, FontCatalogError> {
        let limits = TextShapeConfig::default();
        if !request.is_valid_for(platform)
            || request.families.len() != quoted.len()
            || text.chars().count() > limits.max_text_codepoints
        {
            return Err(FontCatalogError::Invalid("invalid fallback request"));
        }
        let boundaries: Vec<_> = GraphemeClusterSegmenter::new().segment_str(text).collect();
        let mut coverage = Coverage {
            missing: boundaries
                .windows(2)
                .map(|span| &text[span[0]..span[1]])
                .collect(),
            selections: Vec::new(),
            limit: limits.max_fallback_faces,
        };
        for (family, quoted) in request.families.iter().zip(quoted) {
            let generic = if *quoted {
                None
            } else {
                GenericFamily::parse(family)
            };
            let named = FontRequest {
                families: vec![family.clone()],
                weight: request.weight,
                width_percent: request.width_percent,
                style: request.style,
            };
            if generic.is_none()
                && let ProjectFontResolution::Native { selection, .. } =
                    self.resolve(&named, platform)?
            {
                coverage.append(&self.catalog, selection)?;
            } else if let Some(selection) = platform.platform_family(&named, family, generic)? {
                coverage.append(platform, selection)?;
            }
            if !coverage.selections.is_empty() && coverage.missing.is_empty()
                || coverage.selections.len() >= coverage.limit
            {
                break;
            }
        }
        if coverage.selections.is_empty()
            && let Some(selection) =
                platform.platform_family(request, "sans-serif", Some(GenericFamily::SansSerif))?
        {
            coverage.append(platform, selection)?;
        }
        let emoji = CodePointSetData::new::<EmojiPresentation>();
        if text
            .chars()
            .any(|ch| ch == '\u{fe0f}' || emoji.contains(ch))
            && let Some(selection) =
                platform.platform_family(request, "emoji", Some(GenericFamily::Emoji))?
        {
            coverage.append(platform, selection)?;
        }
        let language = Language::parse(locale).ok();
        let scripts = CodePointMapData::<Script>::new();
        let missing: BTreeSet<_> = coverage
            .missing
            .iter()
            .flat_map(|s| s.chars())
            .map(|ch| scripts.get(ch))
            .map(|script| (matches!(script, Script::Common | Script::Inherited), script))
            .collect();
        // Script-specific faces frequently provide the punctuation needed by a
        // neighboring Common run. Resolve that run only after checking them.
        for (_, script) in missing {
            if coverage.missing.is_empty() || coverage.selections.len() >= coverage.limit {
                break;
            }
            if !coverage
                .missing
                .iter()
                .any(|s| s.chars().any(|ch| scripts.get(ch) == script))
            {
                continue;
            }
            let Some(code) = PropertyNamesShort::new().get_locale_script(script) else {
                continue;
            };
            let Ok(code) = fontique::Script::parse(code.as_str()) else {
                continue;
            };
            let key = FallbackKey::new(code, language.as_ref());
            if let Some(name) = platform.fallback_family(key)
                && let Some(selection) = platform.platform_family(request, &name, None)?
            {
                coverage.append(platform, selection)?;
            }
            let alternates: &[&str] = match script {
                Script::Han | Script::Hiragana | Script::Katakana => &[
                    "Hiragino Sans",
                    "Hiragino Sans GB",
                    "Microsoft YaHei",
                    "Yu Gothic",
                    "Noto Sans CJK SC",
                    "Noto Sans CJK JP",
                    "WenQuanYi Zen Hei",
                ],
                Script::Hangul => &["Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR"],
                Script::Common => &["Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2"],
                _ => &[],
            };
            for family in alternates {
                if coverage.selections.len() >= coverage.limit
                    || !coverage
                        .missing
                        .iter()
                        .any(|s| s.chars().any(|ch| scripts.get(ch) == script))
                {
                    break;
                }
                if let Some(selection) = platform.platform_family(request, family, None)? {
                    coverage.append(platform, selection)?;
                }
            }
        }
        if coverage.selections.is_empty() {
            return Err(FontCatalogError::Invalid(
                "no usable installed or embedded text face",
            ));
        }
        Ok(coverage.selections)
    }

    pub fn native_font(
        &self,
        platform: &FontCatalog,
        selection: &FontSelection,
    ) -> Result<NativeFont, TextShapeError> {
        let (_, bytes) = self
            .face(selection.face)
            .or_else(|| platform.face(selection.face))
            .ok_or(TextShapeError::Invalid("font selection no longer present"))?;
        NativeFont::from_authenticated(selection.clone(), bytes)
    }
}

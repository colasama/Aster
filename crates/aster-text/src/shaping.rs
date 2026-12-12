use std::sync::Arc;

use harfrust::{Buffer, Direction, Font, Script, ShapeOptions, ShaperFont, Tag};
use icu_properties::{
    CodePointSetData,
    props::{DefaultIgnorableCodePoint, EmojiPresentation},
};
use icu_segmenter::GraphemeClusterSegmenter;
use read_fonts::{FontRef, TableProvider};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use thiserror::Error;
use unicode_bidi::{Level, ParagraphBidiInfo};

use crate::{FontFaceId, FontSelection, LoadedFont};

#[derive(Clone, Debug, clap::Args)]
pub struct TextShapeConfig {
    #[arg(long, default_value_t = Self::default().max_text_codepoints)]
    pub max_text_codepoints: usize,
    #[arg(long, default_value_t = Self::default().max_shaped_glyphs)]
    pub max_shaped_glyphs: usize,
    #[arg(long, default_value_t = Self::default().max_fallback_faces)]
    pub max_fallback_faces: usize,
    #[arg(long, default_value_t = Self::default().max_layout_work)]
    pub max_layout_work: usize,
    /// Use the primary typeface's .notdef glyph when no admitted face covers a cluster.
    #[arg(long)]
    pub use_missing_glyph: bool,
}

impl Default for TextShapeConfig {
    fn default() -> Self {
        Self {
            max_text_codepoints: 20_000,
            max_shaped_glyphs: 65_536,
            max_fallback_faces: 16,
            max_layout_work: 1_048_576,
            use_missing_glyph: false,
        }
    }
}

#[derive(Debug, Error)]
pub enum TextShapeError {
    #[error("text resource limit exceeded: {0}")]
    Limit(&'static str),
    #[error("invalid text input: {0}")]
    Invalid(&'static str),
    #[error("unsupported native text: {0}")]
    Unsupported(&'static str),
    #[error("no admitted fallback font covers UTF-16 interval {start}..{end}")]
    MissingGlyph { start: u32, end: u32 },
    #[error("native shaping failed: {0}")]
    Shaping(#[from] harfrust::ShapeError),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextDirection {
    #[default]
    LeftToRight,
    RightToLeft,
}

impl TextDirection {
    pub(crate) fn levels(self, text: &str) -> Vec<Level> {
        if text.is_empty() {
            return Vec::new();
        }
        let level = match self {
            Self::LeftToRight => Level::ltr(),
            Self::RightToLeft => Level::rtl(),
        };
        ParagraphBidiInfo::new(text, Some(level)).reordered_levels(0..text.len())
    }
}

/// Owns an authenticated physical face at one complete variation location.
#[derive(Clone)]
pub struct NativeFont {
    pub(crate) selection: FontSelection,
    pub(crate) font: Font,
    pub(crate) data: Arc<[u8]>,
}

impl NativeFont {
    /// Unhinted ink bounds relative to the alphabetic baseline, with screen-space Y.
    pub fn glyph_bounds(&self, glyph_id: u32, size: f32) -> Result<[f64; 4], TextShapeError> {
        use skrifa::{MetadataProvider, instance::Size, raw::types::GlyphId};
        if !size.is_finite() || size <= 0.0 || size > 4096.0 || glyph_id >= self.font.num_glyphs() {
            return Err(TextShapeError::Invalid("glyph metric input"));
        }
        let face = skrifa::FontRef::from_index(&self.data, self.selection.face.index)
            .map_err(|_| TextShapeError::Invalid("glyph metric face"))?;
        let location = face.axes().location(
            self.selection
                .variations
                .iter()
                .map(|(tag, value)| (skrifa::raw::types::Tag::new(tag), *value)),
        );
        let glyph = GlyphId::new(glyph_id);
        if let Some(bitmap) = face.bitmap_strikes().glyph_for_size(Size::new(size), glyph) {
            let rect =
                crate::raster_bitmap::BitmapRaster::bounds(&bitmap, self.font.units_per_em(), size);
            if rect.iter().any(|n| !n.is_finite()) {
                return Err(TextShapeError::Invalid("bitmap ink bounds"));
            }
            return Ok(rect.map(f64::from));
        }
        let metrics = face.glyph_metrics(Size::new(size), &location);
        if let Ok(colr) = face.colr()
            && let Some(layers) = colr.v0_base_glyph(glyph)
        {
            if layers.len() > 256 {
                return Err(TextShapeError::Limit("color glyph layers"));
            }
            let mut bounds = [
                f64::INFINITY,
                f64::INFINITY,
                f64::NEG_INFINITY,
                f64::NEG_INFINITY,
            ];
            for index in layers {
                let layer = colr
                    .v0_layer(index)
                    .and_then(|(id, _)| metrics.bounds(id.into()))
                    .ok_or(TextShapeError::Invalid("color layer metrics"))?;
                bounds[0] = bounds[0].min(layer.x_min as f64);
                bounds[1] = bounds[1].min(-layer.y_max as f64);
                bounds[2] = bounds[2].max(layer.x_max as f64);
                bounds[3] = bounds[3].max(-layer.y_min as f64);
            }
            if bounds[0].is_finite() {
                return Ok(bounds);
            }
        }
        let Some(bounds) = metrics.bounds(glyph) else {
            // Whitespace in bitmap-only fonts can have an advance without any ink.
            return Ok([0.; 4]);
        };
        Ok([
            bounds.x_min as f64,
            -bounds.y_max as f64,
            bounds.x_max as f64,
            -bounds.y_min as f64,
        ])
    }

    pub fn matches_glyph(&self, glyph: &PositionedGlyph) -> bool {
        self.selection.face == glyph.face
            && self
                .selection
                .variations
                .iter()
                .map(|(tag, value)| (*tag, *value))
                .eq(glyph.variations.iter().copied())
    }

    pub fn new(selection: FontSelection, bytes: LoadedFont) -> Result<Self, TextShapeError> {
        let hash: [u8; 32] = Sha256::digest(&bytes.data).into();
        if hash != bytes.sha256 {
            return Err(TextShapeError::Invalid("font bytes differ from digest"));
        }
        Self::from_authenticated(selection, bytes)
    }

    pub(crate) fn from_authenticated(
        selection: FontSelection,
        bytes: LoadedFont,
    ) -> Result<Self, TextShapeError> {
        if bytes.sha256 != selection.face.sha256
            || selection.variations.len() > 64
            || selection.variations.values().any(|v| !v.is_finite())
        {
            return Err(TextShapeError::Invalid(
                "font content or variation identity",
            ));
        }
        let tables = FontRef::from_index(&bytes.data, selection.face.index)
            .map_err(|_| TextShapeError::Invalid("font face index"))?;
        let axes = match tables.fvar() {
            Ok(fvar) => fvar
                .axes()
                .map_err(|_| TextShapeError::Invalid("variation axes"))?
                .to_vec(),
            Err(read_fonts::ReadError::TableIsMissing(_)) => Vec::new(),
            Err(_) => return Err(TextShapeError::Invalid("variation axes")),
        };
        for (tag, value) in &selection.variations {
            let axis = axes
                .iter()
                .find(|axis| axis.axis_tag() == Tag::new(tag))
                .ok_or(TextShapeError::Invalid("unknown variation axis"))?;
            if *value < axis.min_value().to_f32() || *value > axis.max_value().to_f32() {
                return Err(TextShapeError::Invalid("variation coordinate outside axis"));
            }
        }
        let data = bytes.data;
        let source: Arc<dyn AsRef<[u8]> + Send + Sync> = Arc::new(Arc::clone(&data));
        let base =
            Font::new(source, selection.face.index).ok_or(TextShapeError::Invalid("font model"))?;
        let font = base
            .instance_builder()
            .variations(
                selection
                    .variations
                    .iter()
                    .map(|(tag, value)| (Tag::new(tag), *value)),
            )
            .build();
        if !(16..=16_384).contains(&font.units_per_em()) || font.num_glyphs() == 0 {
            return Err(TextShapeError::Invalid("font metrics"));
        }
        Ok(Self {
            selection,
            font,
            data,
        })
    }

    /// Canvas middle aligns the normalized typographic em box, quantized to layout units.
    pub fn middle_baseline_offset(&self, size: f64) -> Result<f64, TextShapeError> {
        let metrics = self.font.metrics();
        let line = metrics
            .typo_line
            .or(metrics.hhea_line)
            .ok_or(TextShapeError::Unsupported(
                "font has no horizontal line metrics",
            ))?;
        let ascent = line.ascender.to_f64();
        let descent = line.descender.to_f64();
        if !(0.0..=4096.0).contains(&size) || ascent <= descent {
            return Err(TextShapeError::Invalid("font baseline metrics"));
        }
        Ok(((size * ascent / (ascent - descent) - size / 2.0) * 64.0).floor() / 64.0)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PositionedGlyph {
    pub face: FontFaceId,
    pub variations: Vec<([u8; 4], f32)>,
    pub glyph_id: u32,
    pub cluster_start: u32,
    pub cluster_end: u32,
    pub advance: [f64; 2],
    pub offset: [f64; 2],
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ShapedText {
    pub glyphs: Vec<PositionedGlyph>,
    pub advance: f64,
    pub middle_baseline_offset: f64,
}

pub struct TextShaper {
    pub(crate) config: TextShapeConfig,
}

impl TextShaper {
    pub fn new(config: TextShapeConfig) -> Result<Self, TextShapeError> {
        if config.max_text_codepoints == 0
            || config.max_text_codepoints > 20_000
            || config.max_shaped_glyphs == 0
            || config.max_shaped_glyphs > 65_536
            || config.max_fallback_faces == 0
            || config.max_fallback_faces > 64
            || config.max_layout_work == 0
            || config.max_layout_work > 16_777_216
        {
            return Err(TextShapeError::Invalid("shaping limits"));
        }
        Ok(Self { config })
    }

    pub fn shape(
        &self,
        text: &str,
        size: f64,
        direction: TextDirection,
        language: &str,
        fonts: &[NativeFont],
    ) -> Result<ShapedText, TextShapeError> {
        if text.len() > self.config.max_text_codepoints * 4
            || text.chars().count() > self.config.max_text_codepoints
        {
            return Err(TextShapeError::Limit("input codepoints"));
        }
        if fonts.is_empty()
            || fonts.len() > self.config.max_fallback_faces
            || !size.is_finite()
            || size <= 0.0
            || size > 4096.0
            || language.is_empty()
            || language.len() > 64
            || !language.is_ascii()
        {
            return Err(TextShapeError::Invalid("font chain, size or language"));
        }
        let language: harfrust::Language = language
            .parse()
            .map_err(|_| TextShapeError::Invalid("language tag"))?;
        let boundaries: Vec<_> = GraphemeClusterSegmenter::new().segment_str(text).collect();
        let levels = direction.levels(text);
        let mut runs: Vec<(usize, usize, usize, Option<Script>, Level, u32)> = Vec::new();
        let mut utf16 = 0_u32;
        let mut probe = Buffer::new();
        probe.push_str(text);
        probe.guess_segment_properties();
        let mut previous_script = probe.script();
        let shapers: Vec<_> = fonts
            .iter()
            .map(|font| ShaperFont::new(&font.font))
            .collect();
        let ignored = CodePointSetData::new::<DefaultIgnorableCodePoint>();
        let color_emoji = CodePointSetData::new::<EmojiPresentation>();
        for span in boundaries.windows(2) {
            let grapheme = &text[span[0]..span[1]];
            let end = utf16 + grapheme.encode_utf16().count() as u32;
            let covers = |index: usize| {
                grapheme.chars().all(|ch| {
                    ignored.contains(ch) || shapers[index].nominal_glyph(ch as u32).is_some()
                })
            };
            let emoji = grapheme.contains('\u{fe0f}')
                || (!grapheme.contains('\u{fe0e}')
                    && grapheme.chars().any(|ch| color_emoji.contains(ch)));
            let face = (0..fonts.len())
                .find(|&i| emoji && fonts[i].selection.family.contains("Emoji") && covers(i))
                .or_else(|| (0..fonts.len()).find(|&i| covers(i)))
                .or_else(|| self.config.use_missing_glyph.then_some(0))
                .ok_or(TextShapeError::MissingGlyph { start: utf16, end })?;
            let mut properties = Buffer::new();
            properties.push_str(grapheme);
            properties.guess_segment_properties();
            let script = properties.script().or(previous_script);
            let level = levels[span[0]];
            if let Some(last) = runs
                .last_mut()
                .filter(|run| run.2 == face && run.3 == script && run.4 == level)
            {
                last.1 = span[1];
            } else {
                runs.push((span[0], span[1], face, script, level, utf16));
            }
            previous_script = script;
            utf16 = end;
        }
        let order =
            ParagraphBidiInfo::reorder_visual(&runs.iter().map(|run| run.4).collect::<Vec<_>>());
        let mut result = ShapedText {
            glyphs: Vec::new(),
            advance: 0.0,
            middle_baseline_offset: fonts[0].middle_baseline_offset(size)?,
        };
        for index in order {
            let (start, end, face, script, level, base) = runs[index];
            let font = &fonts[face];
            let end_utf16 = base + text[start..end].encode_utf16().count() as u32;
            let mut buffer = Buffer::new();
            let mut cluster = base;
            for ch in text[start..end].chars() {
                buffer.push(ch as u32, cluster);
                cluster += ch.len_utf16() as u32;
            }
            buffer.set_pre_context(&text[..start]);
            buffer.set_post_context(&text[end..]);
            buffer.set_script(script);
            buffer.set_language(Some(language.clone()));
            buffer.set_direction(if level.is_rtl() {
                Direction::RightToLeft
            } else {
                Direction::LeftToRight
            });
            harfrust::shape(&shapers[face], &mut buffer, ShapeOptions::default())?;
            if !buffer.allocation_successful()
                || buffer.len()
                    > self
                        .config
                        .max_shaped_glyphs
                        .saturating_sub(result.glyphs.len())
            {
                return Err(TextShapeError::Limit(
                    "shaping expansion or operation budget",
                ));
            }
            let mut ends: Vec<_> = buffer.glyph_infos().iter().map(|g| g.cluster).collect();
            ends.push(end_utf16);
            ends.sort_unstable();
            ends.dedup();
            let scale = size / f64::from(font.font.units_per_em());
            for (info, position) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
                if info.glyph_id == 0 && !self.config.use_missing_glyph {
                    return Err(TextShapeError::MissingGlyph {
                        start: info.cluster,
                        end: end_utf16,
                    });
                }
                let cluster_end = ends
                    .get(ends.partition_point(|value| *value <= info.cluster))
                    .copied()
                    .ok_or(TextShapeError::Invalid("shaped cluster interval"))?;
                let advance = [
                    f64::from(position.x_advance) * scale,
                    -f64::from(position.y_advance) * scale,
                ];
                result.advance += advance[0];
                result.glyphs.push(PositionedGlyph {
                    face: font.selection.face,
                    variations: font
                        .selection
                        .variations
                        .iter()
                        .map(|(tag, value)| (*tag, *value))
                        .collect(),
                    glyph_id: info.glyph_id,
                    cluster_start: info.cluster,
                    cluster_end,
                    advance,
                    offset: [
                        f64::from(position.x_offset) * scale,
                        -f64::from(position.y_offset) * scale,
                    ],
                });
            }
        }
        Ok(result)
    }
}

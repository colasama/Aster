mod caret;

use std::collections::BTreeMap;

use icu_segmenter::{GraphemeClusterSegmenter, WordSegmenter};
use serde::{Deserialize, Serialize};

use crate::{NativeFont, ShapedText, TextDirection, TextShapeConfig, TextShapeError, TextShaper};

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextAlignment {
    #[default]
    Left,
    Center,
    Right,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TextLayoutRequest {
    pub text: String,
    pub width: f64,
    pub height: f64,
    pub font_size: f64,
    pub tracking: f64,
    pub leading: f64,
    pub alignment: TextAlignment,
    pub direction: TextDirection,
    pub language: String,
    pub per_grapheme: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LayoutLine {
    /// Offset in textarea UTF-16 units, with CRLF normalized to one line separator.
    #[serde(default)]
    pub source_start: u32,
    pub text: String,
    pub width: f64,
    /// Canvas middle baseline anchor, before text animator transforms.
    pub origin: [f64; 2],
    pub fragments: Vec<LayoutFragment>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LayoutFragment {
    pub text: String,
    pub x: f64,
    /// Logical order drives selectors. Visual order drives advances and animated tracking.
    #[serde(default)]
    pub visual_index: usize,
    pub shaped: ShapedText,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TextLayoutResult {
    pub lines: Vec<LayoutLine>,
    pub work_codepoints: usize,
}

/// Reproduces the production word-wrap decisions, including first-token overflow and trimming.
pub struct TextLayout {
    shaper: TextShaper,
}

struct LayoutMeasurements {
    values: BTreeMap<String, ShapedText>,
    work: usize,
    cached_glyphs: usize,
}

impl TextLayout {
    pub fn new(config: TextShapeConfig) -> Result<Self, TextShapeError> {
        Ok(Self {
            shaper: TextShaper::new(config)?,
        })
    }

    pub fn evaluate(
        &self,
        request: &TextLayoutRequest,
        fonts: &[NativeFont],
    ) -> Result<TextLayoutResult, TextShapeError> {
        if request.text.len() > self.shaper.config.max_text_codepoints * 4
            || request.text.chars().count() > self.shaper.config.max_text_codepoints
        {
            return Err(TextShapeError::Limit("layout text"));
        }
        if [
            request.width,
            request.height,
            request.font_size,
            request.tracking,
            request.leading,
        ]
        .iter()
        .any(|v| !v.is_finite())
            || request.width <= 0.0
            || request.height <= 0.0
            || request.width > 1_048_576.0
            || request.height > 1_048_576.0
            || request.font_size <= 0.0
            || request.font_size > 4096.0
            || request.tracking.abs() > 65_536.0
            || request.leading.abs() > 65_536.0
        {
            return Err(TextShapeError::Invalid("layout dimensions"));
        }
        let mut measurements = LayoutMeasurements {
            values: BTreeMap::new(),
            work: 0,
            cached_glyphs: 0,
        };
        // Validate the font and language even for an empty text block.
        measurements.shape("", request, fonts, &self.shaper)?;
        let maximum = request.width * 0.94;
        let mut wrapped = Vec::new();
        let words = WordSegmenter::new_auto(Default::default());
        let normalized = request
            .text
            .replace("\r\n", "\n")
            .replace(['\r', '\u{2028}', '\u{2029}'], "\n");
        let mut source_start = 0u32;
        for hard in normalized.split('\n') {
            let mut line_start = source_start;
            source_start += hard.encode_utf16().count() as u32 + 1;
            if hard.is_empty() {
                wrapped.push((line_start, String::new()));
                continue;
            }
            let points: Vec<_> = words.segment_str(hard).collect();
            let mut line = String::new();
            for span in points.windows(2) {
                let token = &hard[span[0]..span[1]];
                let candidate = format!("{line}{token}");
                if line.is_empty()
                    || measurements.width(&candidate, request, fonts, &self.shaper)? <= maximum
                {
                    line = candidate;
                    continue;
                }
                wrapped.push((
                    line_start,
                    line.trim_end_matches(Self::is_ecma_space).to_owned(),
                ));
                line_start += line.encode_utf16().count() as u32;
                line = token.trim_start_matches(Self::is_ecma_space).to_owned();
                line_start += token[..token.len() - line.len()].encode_utf16().count() as u32;
                if measurements.width(&line, request, fonts, &self.shaper)? <= maximum {
                    continue;
                }
                let remaining = std::mem::take(&mut line);
                let points: Vec<_> = GraphemeClusterSegmenter::new()
                    .segment_str(&remaining)
                    .collect();
                for span in points.windows(2) {
                    let cluster = &remaining[span[0]..span[1]];
                    let candidate = format!("{line}{cluster}");
                    if !line.is_empty()
                        && measurements.width(&candidate, request, fonts, &self.shaper)? > maximum
                    {
                        wrapped.push((line_start, line.clone()));
                        line_start += line.encode_utf16().count() as u32;
                        line = cluster.to_owned();
                    } else {
                        line = candidate;
                    }
                }
            }
            wrapped.push((
                line_start,
                line.trim_end_matches(Self::is_ecma_space).to_owned(),
            ));
        }
        let block_height =
            request.font_size + wrapped.len().saturating_sub(1) as f64 * request.leading;
        let baseline = (request.height - block_height) / 2.0 + request.font_size / 2.0;
        let mut lines = Vec::with_capacity(wrapped.len());
        let mut output_glyphs = 0_usize;
        for (index, (source_start, text)) in wrapped.into_iter().enumerate() {
            let width = measurements.width(&text, request, fonts, &self.shaper)?;
            let x = request.width * 0.03
                + match request.alignment {
                    TextAlignment::Left => 0.0,
                    TextAlignment::Right => maximum - width,
                    TextAlignment::Center => (maximum - width) / 2.0,
                };
            let mut fragments = Vec::new();
            if request.per_grapheme || request.tracking.abs() >= 0.000_01 {
                let points: Vec<_> = GraphemeClusterSegmenter::new().segment_str(&text).collect();
                let levels = request.direction.levels(&text);
                let cluster_levels: Vec<_> =
                    points.windows(2).map(|span| levels[span[0]]).collect();
                let order = unicode_bidi::ParagraphBidiInfo::reorder_visual(&cluster_levels);
                if cluster_levels.iter().any(|level| level.is_rtl()) {
                    // Preserve contextual forms and ligatures across adjacent RTL graphemes.
                    let shaped = measurements.shape(&text, request, fonts, &self.shaper)?;
                    let mut offsets = Vec::new();
                    let mut utf16 = 0;
                    for span in points.windows(2) {
                        let value = &text[span[0]..span[1]];
                        offsets.push(utf16);
                        utf16 += value.encode_utf16().count() as u32;
                        fragments.push(LayoutFragment {
                            text: value.to_owned(),
                            x: 0.,
                            visual_index: 0,
                            shaped: ShapedText {
                                glyphs: Vec::new(),
                                advance: 0.,
                                middle_baseline_offset: shaped.middle_baseline_offset,
                            },
                        });
                    }
                    for glyph in &shaped.glyphs {
                        let cluster = offsets
                            .partition_point(|start| *start <= glyph.cluster_start)
                            .saturating_sub(1);
                        let target = &mut fragments[cluster].shaped;
                        let mut glyph = glyph.clone();
                        glyph.cluster_start -= offsets[cluster];
                        glyph.cluster_end -= offsets[cluster];
                        target.advance += glyph.advance[0];
                        target.glyphs.push(glyph);
                    }
                } else {
                    for span in points.windows(2) {
                        let text = text[span[0]..span[1]].to_owned();
                        let shaped = measurements
                            .shape(&text, request, fonts, &self.shaper)?
                            .clone();
                        fragments.push(LayoutFragment {
                            text,
                            x: 0.,
                            visual_index: 0,
                            shaped,
                        });
                    }
                }
                let mut cursor = 0.;
                for (visual_index, logical_index) in order.into_iter().enumerate() {
                    let fragment = &mut fragments[logical_index];
                    fragment.visual_index = visual_index;
                    fragment.x = cursor;
                    cursor += fragment.shaped.advance + request.tracking;
                    output_glyphs = output_glyphs
                        .checked_add(fragment.shaped.glyphs.len())
                        .filter(|count| *count <= self.shaper.config.max_shaped_glyphs)
                        .ok_or(TextShapeError::Limit("layout output glyphs"))?;
                }
            } else if !text.is_empty() {
                let shaped = measurements.shape(&text, request, fonts, &self.shaper)?;
                output_glyphs = output_glyphs
                    .checked_add(shaped.glyphs.len())
                    .filter(|count| *count <= self.shaper.config.max_shaped_glyphs)
                    .ok_or(TextShapeError::Limit("layout output glyphs"))?;
                let shaped = shaped.clone();
                fragments.push(LayoutFragment {
                    text: text.clone(),
                    x: 0.0,
                    visual_index: 0,
                    shaped,
                });
            }
            lines.push(LayoutLine {
                source_start,
                text,
                width,
                origin: [x, baseline + index as f64 * request.leading],
                fragments,
            });
        }
        Ok(TextLayoutResult {
            lines,
            work_codepoints: measurements.work,
        })
    }

    fn is_ecma_space(ch: char) -> bool {
        matches!(ch, '\u{9}'..='\u{d}' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' |
            '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
    }
}

impl LayoutMeasurements {
    fn shape(
        &mut self,
        text: &str,
        request: &TextLayoutRequest,
        fonts: &[NativeFont],
        shaper: &TextShaper,
    ) -> Result<&ShapedText, TextShapeError> {
        if !self.values.contains_key(text) {
            self.work = self
                .work
                .checked_add(text.chars().count().max(1))
                .filter(|work| *work <= shaper.config.max_layout_work)
                .ok_or(TextShapeError::Limit("layout measurement work"))?;
            let shaped = shaper.shape(
                text,
                request.font_size,
                request.direction,
                &request.language,
                fonts,
            )?;
            if self.cached_glyphs + shaped.glyphs.len() > shaper.config.max_shaped_glyphs {
                self.values.clear();
                self.cached_glyphs = 0;
            }
            self.cached_glyphs += shaped.glyphs.len();
            self.values.insert(text.to_owned(), shaped);
        }
        self.values
            .get(text)
            .ok_or(TextShapeError::Invalid("layout measurement cache"))
    }

    fn width(
        &mut self,
        text: &str,
        request: &TextLayoutRequest,
        fonts: &[NativeFont],
        shaper: &TextShaper,
    ) -> Result<f64, TextShapeError> {
        if request.tracking.abs() < 0.000_01 {
            return Ok(self.shape(text, request, fonts, shaper)?.advance);
        }
        self.work = self
            .work
            .checked_add(text.chars().count())
            .filter(|v| *v <= shaper.config.max_layout_work)
            .ok_or(TextShapeError::Limit("tracked layout measurement work"))?;
        if !text.is_ascii()
            && request
                .direction
                .levels(text)
                .iter()
                .any(|level| level.is_rtl())
        {
            let count = GraphemeClusterSegmenter::new()
                .segment_str(text)
                .count()
                .saturating_sub(2);
            return Ok(
                self.shape(text, request, fonts, shaper)?.advance + count as f64 * request.tracking
            );
        }
        let points: Vec<_> = GraphemeClusterSegmenter::new().segment_str(text).collect();
        let mut width = 0.0;
        for span in points.windows(2) {
            width += self
                .shape(&text[span[0]..span[1]], request, fonts, shaper)?
                .advance;
        }
        Ok(width + points.len().saturating_sub(2) as f64 * request.tracking)
    }
}

use super::{LayoutLine, TextDirection};
use icu_segmenter::GraphemeClusterSegmenter;
use std::collections::BTreeMap;

impl LayoutLine {
    /// One signed interval per grapheme, in logical order. A ligature shares its advance
    /// between the graphemes it covers. Combining sequences remain a single caret stop.
    pub fn caret_spans(&self, direction: TextDirection) -> Vec<(u32, u32, f32, f32)> {
        let mut clusters = BTreeMap::new();
        let mut offset = 0;
        for fragment in &self.fragments {
            let mut x = self.origin[0] + fragment.x;
            for glyph in &fragment.shaped.glyphs {
                let end = x + glyph.advance[0];
                let bounds = clusters.entry(offset + glyph.cluster_start).or_insert((
                    offset + glyph.cluster_end,
                    x,
                    end,
                ));
                bounds.2 = end;
                x = end;
            }
            offset += fragment.text.encode_utf16().count() as u32;
        }
        let levels = direction.levels(&self.text);
        let mut boundaries = Vec::new();
        let mut utf16 = 0;
        let mut previous = 0;
        for byte in GraphemeClusterSegmenter::new().segment_str(&self.text) {
            utf16 += self.text[previous..byte].encode_utf16().count() as u32;
            boundaries.push((utf16, byte));
            previous = byte;
        }
        let mut result = Vec::new();
        for (start, (end, x, right)) in clusters {
            let first = boundaries.partition_point(|&(offset, _)| offset < start);
            let last = boundaries.partition_point(|&(offset, _)| offset <= end);
            let Some(range) = boundaries.get(first..last).filter(|r| r.len() > 1) else {
                continue;
            };
            let (left, right) = if levels[range[0].1].is_rtl() {
                (right, x)
            } else {
                (x, right)
            };
            let step = (right - left) / (range.len() - 1) as f64;
            for (i, pair) in range.windows(2).enumerate() {
                let x = left + step * i as f64;
                result.push((
                    self.source_start + pair[0].0,
                    self.source_start + pair[1].0,
                    x as f32,
                    (x + step) as f32,
                ));
            }
        }
        result
    }
}

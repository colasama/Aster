use skrifa::{
    FontRef,
    raw::{TableProvider, types::GlyphId},
};

use crate::{
    GlyphHinting, GlyphImage, GlyphImageFormat, GlyphPaint, GlyphRasterConfig, GlyphRasterError,
    GlyphRasterRequest, raster_outline::OutlineRaster,
};

impl GlyphImage {
    /// COLRv0 layers use the default CPAL palette, with 0xffff selecting foreground paint.
    pub(crate) fn render_color_layers(
        &mut self,
        face: &FontRef<'_>,
        request: &GlyphRasterRequest,
        config: &GlyphRasterConfig,
    ) -> Result<bool, GlyphRasterError> {
        let Ok(colr) = face.colr() else {
            return Ok(false);
        };
        let Some(range) = colr.v0_base_glyph(GlyphId::new(request.glyph_id)) else {
            return Ok(false);
        };
        if range.len() > 256 {
            return Err(GlyphRasterError::Limit("color glyph layers"));
        }
        let cpal = face
            .cpal()
            .map_err(|_| GlyphRasterError::Invalid("color glyph palette"))?;
        let base = cpal
            .color_record_indices()
            .first()
            .ok_or(GlyphRasterError::Invalid("color palette offset"))?
            .get() as usize;
        let colors = cpal
            .color_records_array()
            .and_then(Result::ok)
            .ok_or(GlyphRasterError::Invalid("color records"))?;
        let mut layers = Vec::new();
        let mut bounds = [i32::MAX, i32::MAX, i32::MIN, i32::MIN];
        let mut scratch = 0;
        let mut layer_request = request.clone();
        layer_request.hinting = GlyphHinting::None;
        layer_request.paint = GlyphPaint::Fill;
        for index in range {
            let (id, palette) = colr
                .v0_layer(index)
                .ok_or(GlyphRasterError::Invalid("color layer"))?;
            let color = if palette == u16::MAX {
                request.foreground
            } else {
                let record = colors
                    .get(base + usize::from(palette))
                    .ok_or(GlyphRasterError::Invalid("color palette index"))?;
                [record.red(), record.green(), record.blue(), record.alpha()]
            };
            layer_request.glyph_id = u32::from(id.to_u16());
            let mut layer = self.clone();
            OutlineRaster::render(face, &layer_request, config, &mut layer)?;
            if layer.width == 0 {
                continue;
            }
            scratch += layer.data.len();
            if scratch > config.max_outline_scratch {
                return Err(GlyphRasterError::Limit("color layer scratch"));
            }
            let [x, y] = layer.origin;
            bounds[0] = bounds[0].min(x);
            bounds[1] = bounds[1].min(y);
            bounds[2] = bounds[2].max(x + layer.width as i32);
            bounds[3] = bounds[3].max(y + layer.height as i32);
            layers.push((layer, color));
        }
        if layers.is_empty() {
            return Ok(true);
        }
        self.origin = [bounds[0], bounds[1]];
        self.width = (bounds[2] - bounds[0]) as u32;
        self.height = (bounds[3] - bounds[1]) as u32;
        self.format = GlyphImageFormat::PremultipliedSrgbRgba;
        self.data = vec![0; config.image_bytes(self.width, self.height, 4)?];
        for (layer, color) in layers {
            for (index, coverage) in layer.data.iter().enumerate() {
                let x = (layer.origin[0] - bounds[0]) as usize + index % layer.width as usize;
                let y = (layer.origin[1] - bounds[1]) as usize + index / layer.width as usize;
                let start = (y * self.width as usize + x) * 4;
                let alpha = (u32::from(*coverage) * u32::from(color[3]) + 127) / 255;
                let source = [color[0], color[1], color[2], 255];
                for (channel, value) in self.data[start..start + 4].iter_mut().zip(source) {
                    *channel =
                        ((u32::from(value) * alpha + u32::from(*channel) * (255 - alpha) + 127)
                            / 255) as u8;
                }
            }
        }
        if let GlyphPaint::Stroke { width } = request.paint {
            self.stroke_mask(width * 0.5, config)?;
        }
        Ok(true)
    }
}

use std::collections::VecDeque;

use crate::{GlyphImage, GlyphImageFormat, GlyphRasterConfig, GlyphRasterError};

impl GlyphImage {
    fn pad(&mut self, margin: u32, config: &GlyphRasterConfig) -> Result<(), GlyphRasterError> {
        let width = self.width + 2 * margin;
        let height = self.height + 2 * margin;
        let channels = self.format.channels();
        let mut data = vec![0; config.image_bytes(width, height, channels)?];
        let stride = width as usize * channels;
        for (y, row) in self
            .data
            .chunks_exact(self.width as usize * channels)
            .enumerate()
        {
            let offset = (y + margin as usize) * stride + margin as usize * channels;
            data[offset..offset + row.len()].copy_from_slice(row);
        }
        self.data = data;
        self.width = width;
        self.height = height;
        for coordinate in &mut self.origin {
            *coordinate -= margin as i32;
        }
        Ok(())
    }

    /// Three separable box passes approximate a Gaussian in linear work per pixel.
    /// Filter color in premultiplied space, including the transparent margin.
    pub(crate) fn blur(
        &mut self,
        sigma: f32,
        config: &GlyphRasterConfig,
    ) -> Result<(), GlyphRasterError> {
        if self.width == 0 {
            return Ok(());
        }
        let ideal = (4. * sigma * sigma + 1.).sqrt();
        let lower = ((ideal - 1.) / 2.).floor();
        let larger =
            ((3. * (sigma * sigma - lower * (lower + 1.))) / (2. * (lower + 1.))).round() as u32;
        let radii = [0, 1, 2].map(|i| lower as u32 + u32::from(i < larger));
        let margin = radii.iter().sum::<u32>();
        if margin == 0 {
            return Ok(());
        }
        self.pad(margin, config)?;
        let mut scratch = vec![0; self.data.len()];
        let channels = self.format.channels();
        let width = self.width as usize;
        let height = self.height as usize;
        for radius in radii.into_iter().filter(|r| *r != 0) {
            let radius = radius as usize;
            let divisor = (radius * 2 + 1) as u32;
            for (w, h) in [(width, height), (height, width)] {
                for y in 0..h {
                    for channel in 0..channels {
                        let source = &self.data[y * w * channels + channel..];
                        let mut sum = 0u32;
                        for i in 0..w + radius {
                            if i < w {
                                sum += u32::from(source[i * channels]);
                            }
                            if i > radius * 2 {
                                sum -= u32::from(source[(i - radius * 2 - 1) * channels]);
                            }
                            if i >= radius {
                                let target = ((i - radius) * h + y) * channels + channel;
                                scratch[target] = ((sum + divisor / 2) / divisor) as u8;
                            }
                        }
                    }
                }
                std::mem::swap(&mut self.data, &mut scratch);
            }
        }
        Ok(())
    }

    /// A bitmap has no path to stroke. Form a centered edge mask using sliding alpha extrema.
    pub(crate) fn stroke_mask(
        &mut self,
        radius: f32,
        config: &GlyphRasterConfig,
    ) -> Result<(), GlyphRasterError> {
        if self.width == 0 {
            return Ok(());
        }
        if self.format == GlyphImageFormat::PremultipliedSrgbRgba {
            self.data = self.data.chunks_exact(4).map(|p| p[3]).collect();
            self.format = GlyphImageFormat::Coverage;
        }
        let radius = radius.ceil() as u32;
        self.pad(radius, config)?;
        let width = self.width as usize;
        let height = self.height as usize;
        let radius = radius as usize;
        let mut scratch = vec![0; self.data.len()];
        let mut queue = VecDeque::<(usize, u8)>::new();
        let mut alpha = self.data.clone();
        for dilate in [true, false] {
            for (w, h) in [(width, height), (height, width)] {
                for y in 0..h {
                    queue.clear();
                    for i in 0..w + radius {
                        let value = if i < w { alpha[y * w + i] } else { 0 };
                        while queue.back().is_some_and(|&(_, last)| {
                            if dilate { last <= value } else { last >= value }
                        }) {
                            queue.pop_back();
                        }
                        queue.push_back((i, value));
                        if queue
                            .front()
                            .is_some_and(|&(index, _)| index + 2 * radius < i)
                        {
                            queue.pop_front();
                        }
                        if i >= radius {
                            scratch[(i - radius) * h + y] = queue.front().map_or(0, |&(_, v)| v);
                        }
                    }
                }
                std::mem::swap(&mut alpha, &mut scratch);
            }
            if dilate {
                std::mem::swap(&mut alpha, &mut self.data);
            } else {
                for (outer, inner) in self.data.iter_mut().zip(&alpha) {
                    *outer = outer.saturating_sub(*inner);
                }
            }
        }
        Ok(())
    }
}

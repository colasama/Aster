use aster_render_compare::image::RgbaImage;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Rect {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Measurements {
    active_layer_count: usize,
    average_luminance: f64,
    minimum_luminance: f64,
    maximum_luminance: f64,
    visible_pixel_ratio: f64,
    empty_frame: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    difference_from_previous: Option<f64>,
}

impl Rect {
    fn fits(&self, image: &RgbaImage) -> bool {
        self.width > 0
            && self.height > 0
            && self.width <= image.width
            && self.height <= image.height
            && self.x <= image.width - self.width
            && self.y <= image.height - self.height
    }

    pub fn crop(&self, image: RgbaImage) -> Result<RgbaImage, Box<dyn std::error::Error>> {
        if !self.fits(&image) {
            return Err("sample crop outside frame".into());
        }
        if image.width == self.width && image.height == self.height {
            return Ok(image);
        }
        let mut pixels = Vec::with_capacity((self.width * self.height * 4) as usize);
        for y in self.y..self.y + self.height {
            let start = ((y * image.width + self.x) * 4) as usize;
            pixels.extend_from_slice(&image.pixels[start..start + self.width as usize * 4]);
        }
        Ok(RgbaImage::new(self.width, self.height, pixels)?)
    }
}

impl Measurements {
    pub fn measure(
        image: &RgbaImage,
        previous: Option<&RgbaImage>,
        active_layer_count: usize,
    ) -> Self {
        let count = f64::from(image.width * image.height);
        let mut minimum = 1.0_f64;
        let mut maximum = 0.0_f64;
        let mut total = 0.0;
        let mut visible = 0;
        for rgba in image.pixels.chunks_exact(4) {
            let value = (0.2126 * f64::from(rgba[0])
                + 0.7152 * f64::from(rgba[1])
                + 0.0722 * f64::from(rgba[2]))
                / 255.0;
            minimum = minimum.min(value);
            maximum = maximum.max(value);
            total += value;
            visible += u32::from(rgba[3] > 1);
        }
        let visible_pixel_ratio = f64::from(visible) / count;
        Self {
            active_layer_count,
            average_luminance: total / count,
            minimum_luminance: minimum,
            maximum_luminance: maximum,
            visible_pixel_ratio,
            empty_frame: visible_pixel_ratio < 0.001 || maximum < 1.0 / 255.0,
            difference_from_previous: previous
                .filter(|p| p.width == image.width && p.height == image.height)
                .map(|p| {
                    let sum = p
                        .pixels
                        .iter()
                        .zip(&image.pixels)
                        .map(|(&a, &b)| u64::from(a.abs_diff(b)))
                        .sum::<u64>();
                    sum as f64 / (count * 4.0 * 255.0)
                }),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Sheet {
    width: u32,
    height: u32,
    cells: Vec<Cell>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Cell {
    image: Rect,
    label_x: u32,
    label_y: u32,
    label: String,
}

impl Sheet {
    pub fn canvas(&self, count: usize) -> Result<RgbaImage, Box<dyn std::error::Error>> {
        if self.cells.len() != count
            || !(1..=4096).contains(&self.width)
            || !(1..=4096).contains(&self.height)
        {
            return Err("invalid contact sheet dimensions or cell count".into());
        }
        let pixels = [17, 17, 17, 255].repeat((self.width * self.height) as usize);
        Ok(RgbaImage::new(self.width, self.height, pixels)?)
    }

    pub fn place(
        &self,
        index: usize,
        canvas: &mut RgbaImage,
        source: &RgbaImage,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let cell = self.cells.get(index).ok_or("missing contact sheet cell")?;
        let r = &cell.image;
        if !r.fits(canvas)
            || cell.label.len() > 12
            || cell.label_x >= canvas.width
            || cell.label_y >= canvas.height
        {
            return Err("invalid contact sheet placement".into());
        }
        for y in 0..r.height {
            let sy = ((2 * y + 1) * source.height) / (2 * r.height);
            for x in 0..r.width {
                let sx = ((2 * x + 1) * source.width) / (2 * r.width);
                let start = ((sy * source.width + sx) * 4) as usize;
                let dst = (((y + r.y) * canvas.width + x + r.x) * 4) as usize;
                let alpha = u32::from(source.pixels[start + 3]);
                for channel in 0..3 {
                    canvas.pixels[dst + channel] = ((u32::from(source.pixels[start + channel])
                        * alpha
                        + 17 * (255 - alpha)
                        + 127)
                        / 255) as u8;
                }
            }
        }
        // Fixed 5x7 timestamp glyphs keep labels independent of installed system fonts.
        for (i, byte) in cell.label.bytes().enumerate() {
            let glyph = match byte {
                b'0' => [14, 17, 19, 21, 25, 17, 14],
                b'1' => [4, 12, 4, 4, 4, 4, 14],
                b'2' => [14, 17, 1, 2, 4, 8, 31],
                b'3' => [30, 1, 1, 14, 1, 1, 30],
                b'4' => [2, 6, 10, 18, 31, 2, 2],
                b'5' => [31, 16, 16, 30, 1, 1, 30],
                b'6' => [6, 8, 16, 30, 17, 17, 14],
                b'7' => [31, 1, 2, 4, 8, 8, 8],
                b'8' => [14, 17, 17, 14, 17, 17, 14],
                b'9' => [14, 17, 17, 15, 1, 2, 12],
                b':' => [0, 4, 4, 0, 4, 4, 0],
                b'.' => [0, 0, 0, 0, 0, 4, 4],
                _ => return Err("invalid timestamp character".into()),
            };
            for (row, bits) in glyph.into_iter().enumerate() {
                for column in 0..5 {
                    let x = cell.label_x + i as u32 * 6 + column;
                    let y = cell.label_y + row as u32;
                    if bits & (16 >> column) != 0 && x < canvas.width && y < canvas.height {
                        let start = ((y * canvas.width + x) * 4) as usize;
                        canvas.pixels[start..start + 3].fill(232);
                    }
                }
            }
        }
        Ok(())
    }
}

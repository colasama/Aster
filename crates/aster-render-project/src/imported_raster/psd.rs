use super::{Error, Region};
use aster_project::{MediaEntry, ProjectMediaBinding};
use aster_video::CancellationToken;
use flate2::{Decompress, FlushDecompress, Status};
use std::{collections::BTreeMap, io::Read, ops::Range};

/// Compressed data and channel offsets are shared by every layer of one imported document.
pub(super) struct Psd {
    bytes: Vec<u8>,
    size: [u32; 2],
    channels: u16,
    base_channels: u16,
    sample_bytes: usize,
    composite: usize,
    layers: BTreeMap<String, Layer>,
}

struct Layer {
    region: Region,
    section: bool,
    channels: Vec<(i16, Range<usize>)>,
}

struct Input<'a>(&'a [u8]);

impl<'a> Input<'a> {
    fn take(&mut self, len: usize) -> Result<&'a [u8], Error> {
        let (bytes, rest) = self
            .0
            .split_at_checked(len)
            .ok_or_else(|| Error::Invalid("truncated PSD section".into()))?;
        self.0 = rest;
        Ok(bytes)
    }

    fn section(&mut self) -> Result<Input<'a>, Error> {
        let length = self.u32()? as usize;
        Ok(Input(self.take(length)?))
    }

    fn u16(&mut self) -> Result<u16, Error> {
        let mut bytes = [0; 2];
        self.0.read_exact(&mut bytes)?;
        Ok(u16::from_be_bytes(bytes))
    }

    fn u32(&mut self) -> Result<u32, Error> {
        let mut bytes = [0; 4];
        self.0.read_exact(&mut bytes)?;
        Ok(u32::from_be_bytes(bytes))
    }

    fn layer(
        &mut self,
        document: [u32; 2],
        offset: &mut usize,
    ) -> Result<(Option<u32>, Layer), Error> {
        let top = self.u32()? as i32;
        let left = self.u32()? as i32;
        let bottom = self.u32()? as i32;
        let right = self.u32()? as i32;
        let width = right.saturating_sub(left).max(0) as u32;
        let height = bottom.saturating_sub(top).max(0) as u32;
        let count = self.u16()?;
        if width.max(height) > 30_000 || count > 64 {
            return Err(Error::Invalid("PSD layer exceeds bounds".into()));
        }
        let mut channels = Vec::with_capacity(count as usize);
        for _ in 0..count {
            let id = self.u16()? as i16;
            let length = self.u32()? as usize;
            let end = offset
                .checked_add(length)
                .filter(|_| length >= 2)
                .ok_or_else(|| Error::Invalid("invalid PSD channel size".into()))?;
            channels.push((id, *offset..end));
            *offset = end;
        }
        if self.take(4)? != b"8BIM" {
            return Err(Error::Invalid("invalid PSD blend signature".into()));
        }
        self.take(8)?;
        let mut extra = self.section()?;
        extra.section()?;
        extra.section()?;
        let name_bytes = extra.take(1)?[0] as usize + 1;
        extra.take(name_bytes.next_multiple_of(4) - 1)?;
        let mut id = None;
        let mut section = false;
        while extra.0.len() >= 12 {
            if !matches!(extra.take(4)?, b"8BIM" | b"8B64") {
                return Err(Error::Invalid("invalid PSD tagged block".into()));
            }
            let key = extra.take(4)?;
            let mut data = extra.section()?;
            extra.take(data.0.len() % 2)?;
            match key {
                b"lyid" => id = Some(data.u32()?),
                b"lsct" => section = matches!(data.u32()?, 1..=3),
                _ => {}
            }
        }
        let x = left.saturating_neg().clamp(0, width as i32) as u32;
        let y = top.saturating_neg().clamp(0, height as i32) as u32;
        let w = right
            .min(document[0] as i32)
            .saturating_sub(left.max(0))
            .max(0) as u32;
        let h = bottom
            .min(document[1] as i32)
            .saturating_sub(top.max(0))
            .max(0) as u32;
        let region = Region {
            decoded: [width, height],
            crop: [x, y, w, h],
        };
        Ok((
            id,
            Layer {
                region,
                section,
                channels,
            },
        ))
    }

    // Require the zlib trailer too. An ordinary EOF after the expected pixel count
    // does not distinguish a truncated stream from a verified end of stream.
    fn inflate(&mut self, zip: &mut Decompress, row: &mut [u8]) -> Result<bool, Error> {
        let mut output = row;
        while !output.is_empty() {
            let before_in = zip.total_in();
            let before_out = zip.total_out();
            let status = zip
                .decompress(self.0, output, FlushDecompress::None)
                .map_err(|e| Error::Invalid(format!("invalid PSD ZIP data: {e}")))?;
            let consumed = (zip.total_in() - before_in) as usize;
            let produced = (zip.total_out() - before_out) as usize;
            self.take(consumed)?;
            output = &mut output[produced..];
            if status == Status::StreamEnd {
                return Ok(true);
            }
            if consumed == 0 && produced == 0 {
                return Err(Error::Invalid("incomplete PSD ZIP stream".into()));
            }
        }
        Ok(false)
    }

    fn unpack_row(&mut self, row: &mut [u8]) -> Result<(), Error> {
        let mut rest = row;
        while !rest.is_empty() {
            let control = self.take(1)?[0];
            if control == 128 {
                continue;
            }
            let count = if control < 128 {
                control as usize + 1
            } else {
                257 - control as usize
            };
            let (output, next) = rest
                .split_at_mut_checked(count)
                .ok_or_else(|| Error::Invalid("PSD PackBits run exceeds row".into()))?;
            if control < 128 {
                output.copy_from_slice(self.take(count)?);
            } else {
                output.fill(self.take(1)?[0]);
            }
            rest = next;
        }
        Ok(())
    }
}

impl Psd {
    pub fn parse(bytes: Vec<u8>) -> Result<Self, Error> {
        let mut reader = Input(&bytes);
        if reader.take(4)? != b"8BPS" || reader.u16()? != 1 {
            return Err(Error::Invalid("invalid PSD signature or version".into()));
        }
        reader.take(6)?;
        let channels = reader.u16()?;
        let height = reader.u32()?;
        let width = reader.u32()?;
        let depth = reader.u16()?;
        let base_channels = reader.u16()?;
        if !matches!(base_channels, 1 | 3)
            || !(base_channels..=56).contains(&channels)
            || !matches!(depth, 8 | 16)
            || width.min(height) == 0
            || width.max(height) > 30_000
        {
            return Err(Error::Invalid(
                "unsupported PSD dimensions, depth or color mode".into(),
            ));
        }
        let sample_bytes = (depth / 8) as usize;
        let size = [width, height];
        reader.section()?;
        reader.section()?;
        let mut masks = reader.section()?;
        let composite = bytes.len() - reader.0.len();
        let mut layers = BTreeMap::new();
        if !masks.0.is_empty() {
            let mut records = masks.section()?;
            let end = composite - masks.0.len();
            if !records.0.is_empty() {
                let count = (records.u16()? as i16).unsigned_abs();
                let mut offset = 0;
                let mut decoded = 0_u64;
                let mut occurrences = BTreeMap::new();
                for index in 0..count {
                    let (id, layer) = records.layer(size, &mut offset)?;
                    let [w, h] = layer.region.decoded;
                    decoded += u64::from(w)
                        * u64::from(h)
                        * (layer.channels.len() * sample_bytes + 4) as u64;
                    if decoded > 512 << 20 || offset > records.0.len() {
                        return Err(Error::Invalid(
                            "PSD layers exceed decode or section bounds".into(),
                        ));
                    }
                    let key = if let Some(id) = id {
                        let n = occurrences.entry(id).or_insert(0);
                        *n += 1;
                        if *n == 1 {
                            format!("layer-{id}")
                        } else {
                            format!("layer-{id}-{n}")
                        }
                    } else {
                        format!("index-{index}")
                    };
                    layers.insert(key, layer);
                }
                let start = end - records.0.len();
                for layer in layers.values_mut() {
                    for (_, range) in &mut layer.channels {
                        range.start += start;
                        range.end += start;
                    }
                }
            }
        }
        Ok(Self {
            bytes,
            size,
            channels,
            base_channels,
            sample_bytes,
            composite,
            layers,
        })
    }

    pub fn select(&self, binding: &ProjectMediaBinding) -> Result<Region, Error> {
        let entry = binding
            .entry
            .as_ref()
            .ok_or_else(|| Error::Invalid("PSD binding absent".into()))?;
        let key = entry
            .layer_key
            .as_deref()
            .ok_or_else(|| Error::Invalid("PSD layer key absent".into()))?;
        let region = if entry.import_mode.as_deref() == Some("merged") {
            let [w, h] = self.size;
            if key != "merged"
                || self.bytes.len() - self.composite < 2
                || u64::from(w)
                    * u64::from(h)
                    * (self.channels as usize * self.sample_bytes + 4) as u64
                    > 512 << 20
            {
                return Err(Error::Invalid("invalid or oversized PSD composite".into()));
            }
            Region {
                decoded: self.size,
                crop: [0, 0, w, h],
            }
        } else {
            self.layers
                .get(key)
                .filter(|l| !l.section)
                .ok_or_else(|| Error::Invalid("selected PSD layer unavailable".into()))?
                .region
        };
        let [w, h] = if entry.import_mode.as_deref() == Some("compositionRetainLayerSizes") {
            region.decoded
        } else {
            self.size
        };
        let source = &binding.source;
        if source.width.value().and_then(|n| n.as_f64()) != Some(w as f64)
            || source.height.value().and_then(|n| n.as_f64()) != Some(h as f64)
            || source.layer_count.value().and_then(|n| n.as_f64()) != Some(self.layers.len() as f64)
        {
            return Err(Error::Invalid(
                "PSD dimensions or layer count differ".into(),
            ));
        }
        Ok(region)
    }

    pub fn decode(
        &self,
        entry: &MediaEntry,
        region: Region,
        cancellation: &CancellationToken,
    ) -> Result<Vec<u8>, Error> {
        let [_, _, w, h] = region.crop;
        let mut rgba = vec![0; (w * h * 4) as usize];
        for a in rgba.iter_mut().skip(3).step_by(4) {
            *a = 255;
        }
        if entry.import_mode.as_deref() == Some("merged") {
            self.planes(
                &self.bytes[self.composite..],
                None,
                region,
                &mut rgba,
                cancellation,
            )?;
        } else {
            let layer = entry
                .layer_key
                .as_ref()
                .and_then(|key| self.layers.get(key))
                .ok_or_else(|| Error::Invalid("PSD layer missing".into()))?;
            for (id, range) in &layer.channels {
                if *id >= -1 && *id < self.base_channels as i16 {
                    self.planes(
                        &self.bytes[range.clone()],
                        Some(*id),
                        region,
                        &mut rgba,
                        cancellation,
                    )?;
                }
            }
        }
        Ok(rgba)
    }

    /// Decode one row at a time into the visible crop. ZIP prediction resets at each row.
    fn planes(
        &self,
        data: &[u8],
        layer_channel: Option<i16>,
        region: Region,
        rgba: &mut [u8],
        cancellation: &CancellationToken,
    ) -> Result<(), Error> {
        let [width, height] = region.decoded;
        let [x, y, w, h] = region.crop;
        let channels = if layer_channel.is_some() {
            1
        } else {
            self.channels
        };
        let mut input = Input(data);
        let compression = input.u16()?;
        let mut lengths = Input(if compression == 1 {
            input.take(height as usize * channels as usize * 2)?
        } else {
            &[]
        });
        let mut zip = matches!(compression, 2 | 3).then(|| Decompress::new(true));
        let mut end = false;
        let mut row = vec![0; width as usize * self.sample_bytes];
        for channel in 0..channels {
            let id = layer_channel.unwrap_or(if channel == self.base_channels {
                -1
            } else {
                channel as i16
            });
            for index in 0..height {
                if cancellation.is_cancelled() {
                    return Err(aster_video::FfmpegError::Cancelled.into());
                }
                if let Some(zip) = &mut zip {
                    let previous = zip.total_out();
                    if end {
                        return Err(Error::Invalid("incomplete PSD ZIP plane".into()));
                    }
                    end = input.inflate(zip, &mut row)?;
                    if zip.total_out() - previous != row.len() as u64 {
                        return Err(Error::Invalid("incomplete PSD ZIP row".into()));
                    }
                } else if compression == 1 {
                    Input(input.take(lengths.u16()? as usize)?).unpack_row(&mut row)?;
                } else if compression == 0 {
                    input.0.read_exact(&mut row)?;
                } else {
                    return Err(Error::Invalid("unsupported PSD compression".into()));
                }
                if index < y || index >= y + h || id >= self.base_channels as i16 {
                    continue;
                }
                if compression == 3 {
                    let mut previous = 0_u16;
                    for sample in row.chunks_exact_mut(self.sample_bytes) {
                        if self.sample_bytes == 1 {
                            previous = previous.wrapping_add(u16::from(sample[0]));
                            sample[0] = previous as u8;
                        } else {
                            previous =
                                previous.wrapping_add(u16::from_be_bytes([sample[0], sample[1]]));
                            sample.copy_from_slice(&previous.to_be_bytes());
                        }
                    }
                }
                let dst = ((index - y) * w * 4) as usize;
                let samples = row[x as usize * self.sample_bytes..]
                    .iter()
                    .step_by(self.sample_bytes);
                for (pixel, sample) in rgba[dst..dst + (w * 4) as usize]
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(samples)
                {
                    if id == -1 {
                        pixel[3] = *sample;
                    } else if self.base_channels == 1 {
                        pixel[..3].fill(*sample);
                    } else {
                        pixel[id as usize] = *sample;
                    }
                }
            }
        }
        if let Some(mut zip) = zip
            && !end
        {
            let expected = zip.total_out();
            if !input.inflate(&mut zip, &mut [0])? || zip.total_out() != expected {
                return Err(Error::Invalid("PSD ZIP exceeds declared plane size".into()));
            }
        }
        Ok(())
    }
}

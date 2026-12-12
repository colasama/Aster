mod psd;
mod svg;
#[cfg(test)]
mod tests;

use crate::{NativeProjectDocument, ProjectRasterFrame, ProjectRenderError as Error};
use aster_eval::{
    BundleMediaPixels, ProjectResourceRequests, ResourcePreparationOperation,
    ResourceRequestContext, RetainedRasterKind,
};
use aster_project::{MediaSourceReader, ProjectMediaBinding, ProjectMediaPayload};
use aster_render_ir::{
    CompositionIdentity, MediaFrameDescriptor, MediaKind, MediaSample, MediaSourceDescriptor,
    MediaTextureFormat, RasterOrigin, RasterPixelsDescriptor, RasterSample, ResourceDescriptor,
    ResourceKind, VerifiedResource,
};
use aster_video::CancellationToken;
use psd::Psd;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, btree_map::Entry};
use svg::Svg;

pub(crate) struct ImportedRasters {
    pub reader: MediaSourceReader,
    payloads: BTreeMap<String, Payload>,
    encoded_bytes: u64,
    svg: Svg,
    ready: BTreeMap<RasterKey, Raster>,
}

enum Payload {
    Svg(String),
    Photoshop(Psd),
    Rgba(Vec<u8>),
}

#[derive(Ord, PartialOrd, Eq, PartialEq)]
struct RasterKey {
    source: String,
    svg_target: Option<[u32; 2]>,
}

struct Raster {
    source: VerifiedResource,
    frame: VerifiedResource,
    pixels: VerifiedResource,
}

#[derive(Clone, Copy)]
struct Region {
    decoded: [u32; 2],
    crop: [u32; 4],
}

impl ImportedRasters {
    pub fn new(reader: MediaSourceReader) -> Self {
        Self {
            reader,
            payloads: BTreeMap::new(),
            encoded_bytes: 0,
            svg: Svg::default(),
            ready: BTreeMap::new(),
        }
    }

    pub fn acquire(
        &mut self,
        document: &NativeProjectDocument,
        requests: &ProjectResourceRequests,
        context: &ResourceRequestContext,
        cancellation: &CancellationToken,
    ) -> Result<ProjectRasterFrame, Error> {
        let mut selected = BTreeMap::new();
        for op in &requests.operations {
            let ResourcePreparationOperation::Raster { request } = op else {
                continue;
            };
            let (source, svg_target) = match &request.raster {
                RetainedRasterKind::Text { .. } => continue,
                RetainedRasterKind::Svg {
                    source_id,
                    width,
                    height,
                } => (source_id, Some([*width, *height])),
                RetainedRasterKind::Psd { source_id } => (source_id, None),
            };
            let layer = document
                .scene
                .layer(&request.composition_id, &request.layer_id)?;
            if layer.source_id.value() != Some(source) {
                return Err(Error::Invalid("raster layer source differs".into()));
            }
            // Multiple cloner instances can share a binding. The final request owns its extent.
            selected.insert(
                &request.instance_id,
                RasterKey {
                    source: source.clone(),
                    svg_target,
                },
            );
        }
        let mut output = ProjectRasterFrame::default();
        if selected.is_empty() {
            return Ok(output);
        }
        output.request_sha256 = Some(format!(
            "{:x}",
            Sha256::digest(serde_json::to_vec(requests)?)
        ));
        let mut remaining = document.limits.render_project_pixel_bytes;
        let mut current = BTreeMap::new();
        for (instance, key) in selected {
            if cancellation.is_cancelled() {
                return Err(aster_video::FfmpegError::Cancelled.into());
            }
            let raster = match current.entry(key) {
                Entry::Occupied(entry) => entry.into_mut(),
                Entry::Vacant(entry) => {
                    let raster = self.resolve(
                        entry.key(),
                        document,
                        &requests.header.snapshot_scope,
                        context,
                        cancellation,
                        &mut remaining,
                    )?;
                    output
                        .resources
                        .extend([raster.source.clone(), raster.frame.clone()]);
                    output.pixels.push(BundleMediaPixels {
                        frame: raster.frame.request().hash.clone(),
                        pixels: raster.pixels.clone(),
                    });
                    entry.insert(raster)
                }
            };
            output
                .bindings
                .insert(instance.clone(), Some(raster.frame.request().hash.clone()));
        }
        self.ready = current;
        Ok(output)
    }

    fn resolve(
        &mut self,
        key: &RasterKey,
        document: &NativeProjectDocument,
        scope: &str,
        context: &ResourceRequestContext,
        cancellation: &CancellationToken,
        remaining: &mut usize,
    ) -> Result<Raster, Error> {
        if let Some(cached) = self.ready.remove(key) {
            let ResourceDescriptor::MediaFrame(frame) = &cached.frame.request().descriptor else {
                return Err(Error::Invalid("invalid raster cache descriptor".into()));
            };
            Region::admit([frame.width, frame.height], context, remaining)?;
            return Ok(cached);
        }
        let binding = document.catalog.bind(&key.source)?;
        let media = binding
            .entry
            .as_ref()
            .ok_or_else(|| Error::Invalid("missing raster binding".into()))?;
        let payload = match self.payloads.entry(media.payload_id.clone()) {
            Entry::Occupied(item) => item.into_mut(),
            Entry::Vacant(item) => {
                let limit = if key.svg_target.is_some() {
                    16 << 20
                } else {
                    512 << 20
                };
                let budget = document
                    .limits
                    .sources
                    .project_media_total_bytes
                    .saturating_sub(self.encoded_bytes);
                let snapshot = binding.read(&mut self.reader, None, limit.min(budget))?;
                let data = Payload::parse(snapshot.bytes, &binding)?;
                self.encoded_bytes += snapshot.byte_length;
                item.insert(data)
            }
        };
        let region = payload.region(&binding, key.svg_target)?;
        let [_, _, width, height] = region.crop;
        Region::admit([width, height], context, remaining)?;
        let pixels = match payload {
            Payload::Svg(markup) => self.svg.render(
                markup,
                &binding,
                [width, height],
                context.maximum_raster_pixels,
            )?,
            Payload::Photoshop(psd) => psd.decode(media, region, cancellation)?,
            Payload::Rgba(data) => region.copy_rgba(data)?,
        };
        Raster::new(&binding, scope, region, pixels)
    }
}

impl Payload {
    fn parse(bytes: Vec<u8>, binding: &ProjectMediaBinding) -> Result<Self, Error> {
        match binding.payload.as_deref() {
            Some(ProjectMediaPayload::Svg(_)) => Ok(Self::Svg(
                String::from_utf8(bytes).map_err(|_| Error::Invalid("invalid UTF-8 SVG".into()))?,
            )),
            Some(ProjectMediaPayload::Psd(p)) if p.rgba.is_some() => Ok(Self::Rgba(bytes)),
            Some(ProjectMediaPayload::Psd(_)) => Ok(Self::Photoshop(Psd::parse(bytes)?)),
            _ => Err(Error::Invalid("missing imported raster payload".into())),
        }
    }

    fn region(
        &self,
        binding: &ProjectMediaBinding,
        target: Option<[u32; 2]>,
    ) -> Result<Region, Error> {
        match (self, binding.payload.as_deref(), target) {
            (Self::Svg(_), Some(ProjectMediaPayload::Svg(_)), Some([width, height])) => {
                Ok(Region {
                    decoded: [width, height],
                    crop: [0, 0, width, height],
                })
            }
            (Self::Photoshop(psd), Some(ProjectMediaPayload::Psd(_)), None) => psd.select(binding),
            (Self::Rgba(_), Some(ProjectMediaPayload::Psd(p)), None) if let Some(raw) = &p.rgba => {
                Ok(Region {
                    decoded: [raw.decoded_width, raw.decoded_height],
                    crop: raw.crop,
                })
            }
            _ => Err(Error::Invalid("imported raster kind differs".into())),
        }
    }
}

impl Region {
    fn admit(
        [width, height]: [u32; 2],
        context: &ResourceRequestContext,
        remaining: &mut usize,
    ) -> Result<(), Error> {
        let pixels = u64::from(width) * u64::from(height);
        let maximum = context
            .maximum_raster_dimension
            .min(context.surface.max_texture_dimension)
            .min(8192);
        if width == 0
            || height == 0
            || width.max(height) > maximum
            || pixels > context.maximum_raster_pixels
            || pixels * 4 > *remaining as u64
        {
            return Err(Error::Invalid(
                "imported raster exceeds texture or frame pixel budget".into(),
            ));
        }
        *remaining -= pixels as usize * 4;
        Ok(())
    }

    fn copy_rgba(&self, bytes: &[u8]) -> Result<Vec<u8>, Error> {
        let [width, height] = self.decoded;
        let [x, y, w, h] = self.crop;
        if width.max(height) > 32768
            || u64::from(width) * u64::from(height) * 4 != bytes.len() as u64
            || x.checked_add(w).is_none_or(|end| end > width)
            || y.checked_add(h).is_none_or(|end| end > height)
        {
            return Err(Error::Invalid("invalid captured PSD layer crop".into()));
        }
        let mut result = Vec::with_capacity((w * h * 4) as usize);
        for row in y..y + h {
            let start = ((row * width + x) * 4) as usize;
            result.extend_from_slice(&bytes[start..start + w as usize * 4]);
        }
        Ok(result)
    }
}

impl Raster {
    fn new(
        binding: &ProjectMediaBinding,
        scope: &str,
        region: Region,
        pixels: Vec<u8>,
    ) -> Result<Self, Error> {
        let [x, y, width, height] = region.crop;
        let mut words = [0; 8];
        for (pair, value) in words.as_chunks_mut::<2>().0.iter_mut().zip(region.crop) {
            let bits = f64::from(value).to_bits();
            pair[0] = bits as u32;
            pair[1] = (bits >> 32) as u32;
        }
        let entry = binding
            .entry
            .as_ref()
            .ok_or_else(|| Error::Invalid("missing raster entry".into()))?;
        let (origin, generation) = if entry.kind == "svg" {
            (
                RasterOrigin::Svg,
                serde_json::to_string(&(&entry.content_identity, width, height))?,
            )
        } else {
            let [decoded_width, decoded_height] = region.decoded;
            (
                RasterOrigin::Psd,
                serde_json::to_string(&(
                    &entry.content_identity,
                    &entry.document_identity,
                    &entry.layer_key,
                    decoded_width,
                    decoded_height,
                    x,
                    y,
                    width,
                    height,
                ))?,
            )
        };
        let source = VerifiedResource::new(
            ResourceKind::MediaSource,
            ResourceDescriptor::MediaSource(MediaSourceDescriptor {
                source_id: CompositionIdentity::Unicode(entry.source_id.clone()),
                content_identity: serde_json::to_string(&(generation, words))?,
                authorization_scope: scope.to_owned(),
                media_kind: MediaKind::Raster,
            }),
            Vec::new(),
        )?;
        let format = MediaTextureFormat::Rgba8UnormSrgb;
        let frame = VerifiedResource::new(
            ResourceKind::MediaFrame,
            ResourceDescriptor::MediaFrame(MediaFrameDescriptor {
                source: source.request().hash.clone(),
                sample: MediaSample::Raster(RasterSample {
                    origin,
                    bounds_f64_le: words,
                }),
                width,
                height,
                format,
            }),
            Vec::new(),
        )?;
        let pixels = VerifiedResource::new(
            ResourceKind::RasterPixels,
            ResourceDescriptor::RasterPixels(RasterPixelsDescriptor {
                frame: frame.request().hash.clone(),
                width,
                height,
                format,
            }),
            pixels,
        )?;
        Ok(Self {
            source,
            frame,
            pixels,
        })
    }
}

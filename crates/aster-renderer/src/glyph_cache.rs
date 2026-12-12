use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
    time::Duration,
};

use crate::{
    GlyphTextAtlas, GlyphTextPass, GlyphTextPipeline, RenderError, glyph_frame::GlyphFrame,
    image_cache::ImageCache,
};
use aster_render_ir::ResourceHash;

/// Frame-bounded immutable atlas/output generations. No CPU composite or readback is involved.
pub(crate) struct GlyphCache {
    pipeline: GlyphTextPipeline,
    pending: BTreeSet<ResourceHash>,
    atlases: BTreeMap<ResourceHash, Arc<GlyphTextAtlas>>,
    outputs: BTreeMap<ResourceHash, GlyphTextPass>,
}

impl GlyphCache {
    pub fn new(
        device: &wgpu::Device,
        catalog: &aster_shaders::ShaderCatalog,
    ) -> Result<Self, RenderError> {
        Ok(Self {
            pipeline: GlyphTextPipeline::new(device, catalog)?,
            pending: BTreeSet::new(),
            atlases: BTreeMap::new(),
            outputs: BTreeMap::new(),
        })
    }

    pub fn diagnostic_output(
        &self,
        input: &crate::NativeGlyphInput,
    ) -> Result<&wgpu::Texture, RenderError> {
        self.outputs
            .get(&input.generation)
            .map(|output| &output.output)
            .ok_or_else(|| RenderError::Invalid("native glyph generation is not resident".into()))
    }

    pub fn retire(
        &mut self,
        device: &wgpu::Device,
        frame: &GlyphFrame,
        timeout: Duration,
    ) -> Result<(), RenderError> {
        let atlases = frame
            .inputs
            .values()
            .map(|i| i.atlas_identity.clone())
            .collect::<BTreeSet<_>>();
        let outputs = frame
            .inputs
            .values()
            .map(|i| i.generation.clone())
            .collect::<BTreeSet<_>>();
        if self.atlases.keys().any(|k| !atlases.contains(k))
            || self.outputs.keys().any(|k| !outputs.contains(k))
        {
            device
                .poll(wgpu::PollType::Wait {
                    submission_index: None,
                    timeout: Some(timeout),
                })
                .map_err(|e| RenderError::Gpu(e.to_string()))?;
            self.pending.retain(|k| outputs.contains(k));
            self.outputs.retain(|k, _| outputs.contains(k));
            self.atlases.retain(|k, _| atlases.contains(k));
        }
        Ok(())
    }

    pub fn prepare(
        &mut self,
        gpu: (&wgpu::Device, &wgpu::Queue),
        frame: &GlyphFrame,
        images: &mut ImageCache,
    ) -> Result<(), RenderError> {
        let (device, queue) = gpu;
        for input in frame.inputs.values() {
            if !self.atlases.contains_key(&input.atlas_identity) {
                let atlas = GlyphTextAtlas::upload(
                    device,
                    queue,
                    Arc::clone(&input.atlas),
                    Default::default(),
                    input.atlas_bytes,
                )?;
                self.atlases.insert(input.atlas_identity.clone(), atlas);
            }
            if !self.outputs.contains_key(&input.generation) {
                let atlas = self
                    .atlases
                    .get(&input.atlas_identity)
                    .ok_or_else(|| RenderError::Invalid("native glyph atlas absent".into()))?;
                let output = self.pipeline.prepare(
                    device,
                    Arc::clone(atlas),
                    &input.plan,
                    input.output_bytes,
                )?;
                if output.generation != input.generation {
                    return Err(RenderError::Invalid(
                        "native glyph output identity differs".into(),
                    ));
                }
                self.pending.insert(input.generation.clone());
                self.outputs.insert(input.generation.clone(), output);
            }
        }
        images.install_derived(
            device,
            frame
                .inputs
                .values()
                .map(|input| {
                    let output = self
                        .outputs
                        .get(&input.generation)
                        .ok_or_else(|| RenderError::Invalid("native glyph output absent".into()))?;
                    Ok((
                        input.frame.clone(),
                        input.generation.clone(),
                        output.output.clone(),
                    ))
                })
                .collect::<Result<Vec<_>, RenderError>>()?,
        )?;
        Ok(())
    }

    pub fn record(&self, encoder: &mut wgpu::CommandEncoder) {
        for generation in &self.pending {
            self.pipeline.record(encoder, &self.outputs[generation]);
        }
    }

    /// Reuse immutable results only after the command stream was successfully submitted.
    pub fn commit(&mut self) {
        self.pending.clear();
    }

    pub fn invalidate(&mut self) {
        self.pending.clear();
        self.outputs.clear();
        self.atlases.clear();
    }
}

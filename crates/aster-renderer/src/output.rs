use std::collections::BTreeMap;

use aster_render_ir::AntiAliasing;
use aster_shaders::ShaderCatalog;
use wgpu::util::DeviceExt;

use crate::{RenderError, SuppliedFrame};

#[path = "effect_variants.rs"]
pub(crate) mod effect_variants;

pub(crate) struct OutputPipelines {
    pub(crate) prepared_motion: Option<PreparedPost>,
    pub(crate) luts: crate::lut_cache::LutCache,
    post_shader: aster_shaders::PostShader,
    post: wgpu::RenderPipeline,
    linear_post: wgpu::RenderPipeline,
    effects: Option<wgpu::RenderPipeline>,
    variants: BTreeMap<Vec<u32>, wgpu::RenderPipeline>,
    post_layout: wgpu::BindGroupLayout,
    aa: BTreeMap<u8, wgpu::RenderPipeline>,
    sampler: wgpu::Sampler,
    lut: wgpu::Texture,
    operations: wgpu::Buffer,
}

#[derive(Clone)]
pub(crate) struct PreparedPost {
    pub source: wgpu::Texture,
    pub binding: wgpu::BindGroup,
    uniforms: wgpu::Buffer,
}

impl OutputPipelines {
    pub(crate) fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        catalog: &ShaderCatalog,
    ) -> Result<Self, RenderError> {
        let entries = (0..8)
            .map(|binding| wgpu::BindGroupLayoutEntry {
                binding,
                visibility: wgpu::ShaderStages::FRAGMENT,
                count: None,
                ty: match binding {
                    1 | 5 => wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    2 | 3 => wgpu::BindingType::Buffer {
                        ty: if binding == 2 {
                            wgpu::BufferBindingType::Uniform
                        } else {
                            wgpu::BufferBindingType::Storage { read_only: true }
                        },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    _ => wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: if binding == 4 {
                            wgpu::TextureViewDimension::D3
                        } else {
                            wgpu::TextureViewDimension::D2
                        },
                        multisampled: false,
                    },
                },
            })
            .collect::<Vec<_>>();
        let post_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("Root display bindings"),
            entries: &entries,
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("Root display layout"),
            bind_group_layouts: &[Some(&post_layout)],
            immediate_size: 0,
        });
        let post_program = catalog.program("post-process")?;
        let constants = post_program
            .pipeline_constants(&BTreeMap::from([("root_zero_operations".into(), 1.0)]))?;
        let constants = constants
            .iter()
            .map(|(key, value)| (key.as_str(), *value))
            .collect::<Vec<_>>();
        let mut post_shader =
            aster_shaders::PostShader::new(&post_program.source).map_err(RenderError::Invalid)?;
        let root = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("Root display without layer operations"),
            source: wgpu::ShaderSource::Naga(std::borrow::Cow::Owned(
                post_shader.variant(&[]).map_err(RenderError::Invalid)?,
            )),
        });
        let post = Self::shader_pipeline(
            device,
            &root,
            Some(&layout),
            "fragment_main",
            &constants,
            wgpu::TextureFormat::Bgra8Unorm,
        );
        let linear_post = Self::shader_pipeline(
            device,
            &root,
            Some(&layout),
            "fragment_main",
            &constants,
            wgpu::TextureFormat::Rgba16Float,
        );
        let aa_program = catalog.program("output-anti-aliasing")?;
        let aa_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("Output anti-aliasing"),
            source: wgpu::ShaderSource::Wgsl(aa_program.source.as_str().into()),
        });
        let mut aa = BTreeMap::new();
        aa.insert(
            1,
            Self::shader_pipeline(
                device,
                &aa_shader,
                None,
                "fxaa",
                &[],
                wgpu::TextureFormat::Bgra8Unorm,
            ),
        );
        for scale in [2, 4] {
            let constants = aa_program
                .pipeline_constants(&BTreeMap::from([("scale".into(), f64::from(scale))]))?;
            let constants = constants
                .iter()
                .map(|(key, value)| (key.as_str(), *value))
                .collect::<Vec<_>>();
            aa.insert(
                scale,
                Self::shader_pipeline(
                    device,
                    &aa_shader,
                    None,
                    "supersample",
                    &constants,
                    wgpu::TextureFormat::Bgra8Unorm,
                ),
            );
        }
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let lut = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Identity LUT"),
            size: wgpu::Extent3d {
                width: 2,
                height: 2,
                depth_or_array_layers: 2,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D3,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let mut pixels = Vec::new();
        for b in [0, 255] {
            for g in [0, 255] {
                for r in [0, 255] {
                    pixels.extend([r, g, b, 255]);
                }
            }
        }
        queue.write_texture(
            lut.as_image_copy(),
            &pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(8),
                rows_per_image: Some(2),
            },
            lut.size(),
        );
        let operations = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Empty root operations"),
            contents: &[0; 64],
            usage: wgpu::BufferUsages::STORAGE,
        });
        Ok(Self {
            prepared_motion: None,
            luts: Default::default(),
            post_shader,
            post,
            linear_post,
            effects: None,
            variants: BTreeMap::new(),
            post_layout,
            aa,
            sampler,
            lut,
            operations,
        })
    }

    pub(crate) fn prepare_effects(&mut self, device: &wgpu::Device) -> Result<(), RenderError> {
        if self.effects.is_none() {
            self.effects = Some(self.build_effect_pipeline(device, self.post_shader.complete())?);
        }
        Ok(())
    }

    fn build_effect_pipeline(
        &self,
        device: &wgpu::Device,
        module: wgpu::naga::Module,
    ) -> Result<wgpu::RenderPipeline, RenderError> {
        let memory = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let internal = device.push_error_scope(wgpu::ErrorFilter::Internal);
        let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("Layer effects"),
            source: wgpu::ShaderSource::Naga(std::borrow::Cow::Owned(module)),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("Layer effects layout"),
            bind_group_layouts: &[Some(&self.post_layout)],
            immediate_size: 0,
        });
        let pipeline = Self::shader_pipeline(
            device,
            &shader,
            Some(&layout),
            "fragment_main",
            &[],
            wgpu::TextureFormat::Rgba16Float,
        );
        let validation_error = pollster::block_on(validation.pop());
        let internal_error = pollster::block_on(internal.pop());
        let memory_error = pollster::block_on(memory.pop());
        if let Some(error) = validation_error.or(internal_error).or(memory_error) {
            return Err(RenderError::Gpu(error.to_string()));
        }
        Ok(pipeline)
    }

    fn shader_pipeline(
        device: &wgpu::Device,
        module: &wgpu::ShaderModule,
        layout: Option<&wgpu::PipelineLayout>,
        entry: &str,
        constants: &[(&str, f64)],
        format: wgpu::TextureFormat,
    ) -> wgpu::RenderPipeline {
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(entry),
            layout,
            vertex: wgpu::VertexState {
                module,
                entry_point: Some("vertex_main"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions {
                    constants,
                    ..Default::default()
                },
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        })
    }

    fn post_bindings(
        &self,
        device: &wgpu::Device,
        bytes: &[u8],
        operations: &wgpu::Buffer,
        sources: (&wgpu::TextureView, &wgpu::TextureView),
        pyramids: (&wgpu::TextureView, &wgpu::TextureView),
    ) -> (wgpu::BindGroup, wgpu::Buffer) {
        let uniforms = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Supplied root post uniforms"),
            contents: bytes,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Root display inputs"),
            layout: &self.post_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(sources.0),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: uniforms.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: operations.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(sources.1),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(pyramids.0),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(pyramids.1),
                },
            ],
        });
        (binding, uniforms)
    }

    pub(crate) fn prepare_motion_post(
        &self,
        device: &wgpu::Device,
        source: &wgpu::Texture,
    ) -> PreparedPost {
        let view = source.create_view(&Default::default());
        let identity = self.lut.create_view(&Default::default());
        let (binding, uniforms) = self.post_bindings(
            device,
            &[0; 96],
            &self.operations,
            (&view, &identity),
            (&view, &view),
        );
        PreparedPost {
            source: source.clone(),
            binding,
            uniforms,
        }
    }

    pub(crate) fn record_layer(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        program: (
            &crate::layer_plan::LayerPlan,
            &crate::layer_stage::LayerStage,
        ),
        targets: (&wgpu::TextureView, &wgpu::TextureView),
        pyramids: (&wgpu::TextureView, &wgpu::TextureView),
        region: Option<crate::effect_region::PixelRegion>,
    ) -> Result<(), RenderError> {
        let (source, output) = targets;
        let (plan, stage) = program;
        let operations = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Supplied layer operations"),
            contents: if plan.operations.is_empty() {
                &[0; 64]
            } else {
                &plan.operations[stage.bytes.clone()]
            },
            usage: wgpu::BufferUsages::STORAGE,
        });
        let pipeline = if plan.operations.is_empty() {
            &self.linear_post
        } else {
            plan.codes
                .as_ref()
                .and_then(|codes| self.variants.get(codes))
                .or(self.effects.as_ref())
                .ok_or_else(|| RenderError::Invalid("effect pipeline absent".into()))?
        };
        let identity = self.lut.create_view(&Default::default());
        let lut = match &plan.lut {
            Some(hash) => self.luts.view(hash)?,
            None => &identity,
        };
        let (bindings, _) = self.post_bindings(
            device,
            &stage.uniforms,
            &operations,
            (source, lut),
            pyramids,
        );
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("Supplied linear layer pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: output,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        if let Some(region) = region {
            if region.width == 0 || region.height == 0 {
                return Ok(());
            }
            pass.set_scissor_rect(region.x, region.y, region.width, region.height);
        }
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &bindings, &[]);
        pass.draw(0..3, 0..1);
        Ok(())
    }

    pub(crate) fn record(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        frame: &SuppliedFrame,
        scene: &wgpu::Texture,
        display: &wgpu::TextureView,
        output: &wgpu::TextureView,
    ) -> Result<(), RenderError> {
        let bindings =
            if let Some(prepared) = self.prepared_motion.as_ref().filter(|p| p.source == *scene) {
                let upload = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("Root post upload"),
                    contents: &frame.post,
                    usage: wgpu::BufferUsages::COPY_SRC,
                });
                encoder.copy_buffer_to_buffer(&upload, 0, &prepared.uniforms, 0, 96);
                prepared.binding.clone()
            } else {
                let view = scene.create_view(&Default::default());
                let identity = self.lut.create_view(&Default::default());
                self.post_bindings(
                    device,
                    &frame.post,
                    &self.operations,
                    (&view, &identity),
                    (&view, &view),
                )
                .0
            };
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("Linear HDR to sRGB display"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: display,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(frame.output_clear),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.post);
            pass.set_bind_group(0, &bindings, &[]);
            pass.draw(0..3, 0..1);
        }
        self.record_aa(device, encoder, frame.scene.header.aa, display, output)
    }

    pub(crate) fn record_aa(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        aa: AntiAliasing,
        display: &wgpu::TextureView,
        output: &wgpu::TextureView,
    ) -> Result<(), RenderError> {
        let mode = match aa {
            AntiAliasing::Off => return Ok(()),
            AntiAliasing::Fxaa => 1,
            AntiAliasing::Ssaa2x => 2,
            AntiAliasing::Ssaa4x => 4,
        };
        let pipeline = self
            .aa
            .get(&mode)
            .ok_or_else(|| RenderError::Invalid("missing AA pipeline".into()))?;
        let mut entries = vec![wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(display),
        }];
        if mode == 1 {
            entries.push(wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(&self.sampler),
            });
        }
        let bindings = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("AA inputs"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &entries,
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("Display anti-aliasing"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: output,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &bindings, &[]);
        pass.draw(0..3, 0..1);
        Ok(())
    }
}

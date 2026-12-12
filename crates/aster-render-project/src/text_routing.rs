use crate::{
    NativeProjectDocument, NativeProjectText, PreparedProjectText, ProjectRasterFrame,
    ProjectRenderError, ProjectTextRequest, TextCapability, TextFontEvidence,
};
use aster_eval::{
    ProjectResourceRequests, ResourcePreparationOperation, ResourceRequestContext,
    RetainedRasterKind, TextGeometryBounds,
};
use aster_render_ir::{
    CompositionIdentity, MediaFrameDescriptor, MediaKind, MediaSample, MediaSourceDescriptor,
    MediaTextureFormat, RasterOrigin, RasterSample, ResourceDescriptor, ResourceHash, ResourceKind,
    VerifiedResource,
};
use aster_renderer::NativeGlyphInput;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Serialize)]
pub struct ProjectTextRoute {
    pub instance_id: String,
    pub frame: Option<ResourceHash>,
    pub capability: TextCapability,
}

pub struct ProjectTextFrame {
    pub rasters: ProjectRasterFrame,
    pub native: Vec<NativeGlyphInput>,
    pub routes: Vec<ProjectTextRoute>,
}

/// Text and non-text resources are prepared independently, then merged by instance.
pub(crate) struct ProjectTextRouting {
    pub retained: ProjectResourceRequests,
    native: BTreeMap<String, PreparedProjectText>,
}

impl NativeProjectText {
    /// Authenticate the retained subset before merging descriptor-only native glyph resources.
    pub fn acquire(
        &mut self,
        document: &NativeProjectDocument,
        requests: &ProjectResourceRequests,
        context: &ResourceRequestContext,
        pixel_budget: usize,
        acquire: impl FnOnce(&ProjectResourceRequests) -> Result<ProjectRasterFrame, ProjectRenderError>,
    ) -> Result<ProjectTextFrame, ProjectRenderError> {
        let routing = self.partition(document, requests, context)?;
        let retained = acquire(&routing.retained)?;
        let (rasters, native, routes) = routing.merge(retained, pixel_budget)?;
        Ok(ProjectTextFrame {
            rasters,
            native,
            routes,
        })
    }

    pub(crate) fn partition(
        &mut self,
        document: &NativeProjectDocument,
        requests: &ProjectResourceRequests,
        context: &ResourceRequestContext,
    ) -> Result<ProjectTextRouting, ProjectRenderError> {
        let mut native = BTreeMap::new();
        // Repeated cloner instances share a binding. The final request owns its bounds.
        for operation in requests.operations.iter().rev() {
            let ResourcePreparationOperation::Raster { request } = operation else {
                continue;
            };
            let RetainedRasterKind::Text {
                source_time,
                resolution_scale,
                exposure,
                ..
            } = &request.raster
            else {
                continue;
            };
            if native.contains_key(&request.instance_id) {
                continue;
            }
            let text_request = ProjectTextRequest {
                composition: request.composition_id.clone(),
                layer: request.layer_id.clone(),
                source_time: *source_time,
                resolution_scale: *resolution_scale,
                maximum_dimension: context.maximum_raster_dimension,
                locale: context.locale.clone(),
                bounds: None,
            };
            let prepared = self.prepare_samples(
                document,
                text_request,
                exposure.as_ref(),
                context.maximum_raster_pixels,
            )?;
            native.insert(request.instance_id.clone(), prepared);
        }
        let mut retained = requests.clone();
        retained.operations.retain(|operation| !matches!(operation,
            ResourcePreparationOperation::Raster { request } if matches!(request.raster, RetainedRasterKind::Text { .. })));
        Ok(ProjectTextRouting { retained, native })
    }
}

impl ProjectTextRouting {
    pub fn merge(
        self,
        mut rasters: ProjectRasterFrame,
        pixel_budget: usize,
    ) -> Result<
        (
            ProjectRasterFrame,
            Vec<NativeGlyphInput>,
            Vec<ProjectTextRoute>,
        ),
        ProjectRenderError,
    > {
        rasters.validate(&self.retained, pixel_budget)?;
        let mut inputs = Vec::new();
        let mut routes = Vec::new();
        let mut frames = BTreeSet::new();
        for (id, prepared) in self.native {
            let identity = format!(
                "{:x}",
                Sha256::digest(serde_json::to_vec(&(
                    &prepared.project_sha256,
                    &prepared.request,
                    &prepared.atlas.identity,
                    &prepared.plan.size,
                    &prepared.plan.draws,
                    &prepared.plan.samples,
                ))?)
            );
            let source = VerifiedResource::new(
                ResourceKind::MediaSource,
                ResourceDescriptor::MediaSource(MediaSourceDescriptor {
                    source_id: CompositionIdentity::Unicode(prepared.request.layer.clone()),
                    content_identity: identity,
                    authorization_scope: self.retained.header.snapshot_scope.clone(),
                    media_kind: MediaKind::Raster,
                }),
                Vec::new(),
            )?;
            let mut words = [0; 8];
            for (i, value) in prepared.bounds.iter().enumerate() {
                let bits = value.to_bits();
                words[i * 2] = bits as u32;
                words[i * 2 + 1] = (bits >> 32) as u32;
            }
            let frame = VerifiedResource::new(
                ResourceKind::MediaFrame,
                ResourceDescriptor::MediaFrame(MediaFrameDescriptor {
                    source: source.request().hash.clone(),
                    sample: MediaSample::Raster(RasterSample {
                        origin: RasterOrigin::Text,
                        bounds_f64_le: words,
                    }),
                    width: prepared.plan.size.width,
                    height: prepared.plan.size.height,
                    format: MediaTextureFormat::Rgba8UnormSrgb,
                }),
                Vec::new(),
            )?;
            let hash = frame.request().hash.clone();
            if rasters
                .bindings
                .insert(id.clone(), Some(hash.clone()))
                .is_some()
            {
                return Err(ProjectRenderError::Invalid(
                    "native and retained text bindings overlap".into(),
                ));
            }
            let [x, y, width, height] = prepared.bounds;
            rasters.text_bounds.insert(
                id.clone(),
                TextGeometryBounds {
                    x,
                    y,
                    width,
                    height,
                },
            );
            if let Some(bounds) = rasters.text_bounds.get(&id) {
                rasters
                    .motion_text_bounds
                    .insert(id.clone(), bounds.clone());
            }
            routes.push(ProjectTextRoute {
                instance_id: id,
                frame: Some(hash.clone()),
                capability: TextCapability {
                    project_sha256: prepared.project_sha256.clone(),
                    request: prepared.request.clone(),
                    stage: "native-glyph".into(),
                    reason: "Rust glyph atlas and GPU composition".into(),
                    fonts: prepared.fonts.iter().map(TextFontEvidence::from).collect(),
                },
            });
            if frames.insert(hash.clone()) {
                rasters.resources.extend([source, frame]);
                inputs.push(prepared.into_input(hash, pixel_budget as u64)?);
            }
        }
        // This merged internal object is not a purported retained-provider response.
        rasters.request_sha256 = None;
        Ok((rasters, inputs, routes))
    }
}

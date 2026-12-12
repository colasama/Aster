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

/// A validated, immutable recipe scoped to one document and one media authorization scope.
pub(crate) struct TextRecipe {
    input: NativeGlyphInput,
    resources: [VerifiedResource; 2],
    bounds: TextGeometryBounds,
    capability: TextCapability,
}

impl TextRecipe {
    fn new(
        prepared: PreparedProjectText,
        scope: &str,
        pixel_budget: usize,
    ) -> Result<Self, ProjectRenderError> {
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
                authorization_scope: scope.to_owned(),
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
        let [x, y, width, height] = prepared.bounds;
        let capability = TextCapability {
            project_sha256: prepared.project_sha256.clone(),
            request: prepared.request.clone(),
            stage: "native-glyph".into(),
            reason: "Rust glyph atlas and GPU composition".into(),
            fonts: prepared.fonts.iter().map(TextFontEvidence::from).collect(),
        };
        Ok(Self {
            input: prepared.into_input(hash, pixel_budget as u64)?,
            resources: [source, frame],
            bounds: TextGeometryBounds {
                x,
                y,
                width,
                height,
            },
            capability,
        })
    }
}

impl NativeProjectText {
    pub(crate) fn advance_revision(
        &mut self,
        runtime_sha256: &str,
        changed: &BTreeSet<(String, String)>,
    ) {
        self.project_sha256 = runtime_sha256.to_owned();
        self.static_recipes.retain(|_, recipe| {
            let address = &recipe.capability.request;
            !changed.contains(&(address.composition.clone(), address.layer.clone()))
        });
    }

    /// Authenticate non-text rasters independently before adding native glyph descriptors.
    pub fn acquire(
        &mut self,
        document: &NativeProjectDocument,
        requests: &ProjectResourceRequests,
        context: &ResourceRequestContext,
        pixel_budget: usize,
        acquire: impl FnOnce(&ProjectResourceRequests) -> Result<ProjectRasterFrame, ProjectRenderError>,
    ) -> Result<ProjectTextFrame, ProjectRenderError> {
        if self.project_sha256 != document.runtime_sha256 {
            return Err(ProjectRenderError::Invalid(
                "text project revision differs".into(),
            ));
        }
        let mut external = requests.clone();
        external.operations.retain(|operation| !matches!(operation,
            ResourcePreparationOperation::Raster { request } if matches!(request.raster, RetainedRasterKind::Text { .. })));
        let mut rasters = acquire(&external)?;
        rasters.validate(&external, pixel_budget)?;

        let scope = &requests.header.snapshot_scope;
        let mut jobs = BTreeMap::new();
        let mut active = BTreeSet::new();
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
            if jobs.contains_key(&request.instance_id) {
                continue;
            }
            if !source_time.is_finite() {
                return Err(ProjectRenderError::Invalid(
                    "nonfinite text source time".into(),
                ));
            }
            let mut address = ProjectTextRequest {
                composition: request.composition_id.clone(),
                layer: request.layer_id.clone(),
                source_time: *source_time,
                resolution_scale: *resolution_scale,
                maximum_dimension: context.maximum_raster_dimension,
                locale: context.locale.clone(),
                bounds: None,
            };
            // Static recipes survive transform edits, and retire when their text inputs change.
            let cache_key = if exposure.is_none()
                && document
                    .scene
                    .text_animator(&address.composition, &address.layer)?
                    .and_then(|track| track.cache_time(*source_time))
                    .is_none()
            {
                address.source_time = 0.;
                let key: [u8; 32] = Sha256::digest(serde_json::to_vec(&(
                    scope,
                    &address,
                    context.maximum_raster_pixels,
                    pixel_budget,
                ))?)
                .into();
                active.insert(key);
                Some(key)
            } else {
                None
            };
            jobs.insert(
                request.instance_id.clone(),
                (address, *source_time, exposure.as_ref(), cache_key),
            );
        }
        // Retire stale leases before packing the next frame's glyphs.
        self.static_recipes.retain(|key, _| active.contains(key));
        let mut native = Vec::new();
        let mut routes = Vec::new();
        let mut frames = BTreeSet::new();
        for (id, (address, time, exposure, cache_key)) in jobs {
            let fresh;
            let recipe = if let Some(recipe) = cache_key
                .as_ref()
                .and_then(|key| self.static_recipes.get(key))
            {
                recipe
            } else {
                let prepared = self.prepare_samples(
                    document,
                    address,
                    exposure,
                    context.maximum_raster_pixels,
                )?;
                fresh = TextRecipe::new(prepared, scope, pixel_budget)?;
                if let Some(key) = cache_key
                    && self.static_recipes.len() < 64
                {
                    self.static_recipes.entry(key).or_insert(fresh)
                } else {
                    &fresh
                }
            };
            let hash = recipe.resources[1].request().hash.clone();
            if rasters
                .bindings
                .insert(id.clone(), Some(hash.clone()))
                .is_some()
            {
                return Err(ProjectRenderError::Invalid(
                    "native text and imported raster bindings overlap".into(),
                ));
            }
            rasters
                .text_bounds
                .insert(id.clone(), recipe.bounds.clone());
            rasters
                .motion_text_bounds
                .insert(id.clone(), recipe.bounds.clone());
            let mut capability = recipe.capability.clone();
            capability.project_sha256.clone_from(&self.project_sha256);
            capability.request.source_time = time;
            routes.push(ProjectTextRoute {
                instance_id: id,
                frame: Some(hash.clone()),
                capability,
            });
            if frames.insert(hash) {
                rasters.resources.extend(recipe.resources.clone());
                native.push(recipe.input.clone());
            }
        }
        rasters.request_sha256 = None;
        Ok(ProjectTextFrame {
            rasters,
            native,
            routes,
        })
    }
}

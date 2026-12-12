use crate::ProjectRenderError;
use aster_eval::{
    BundleLimits, EvaluationLimits, ExpressionLimits, FramePlanRequest, ProjectResourceRequests,
    ResourceRequestContext, SceneLimits, SceneProject, SurfaceLimits,
};
use aster_project::{MediaSourceLimits, ProjectMediaCatalog, ProjectMediaCatalogLimits};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, clap::Args)]
pub struct ProjectRenderLimits {
    #[arg(long, default_value_t = 67_108_864)]
    pub render_project_input_bytes: usize,
    #[arg(long, default_value_t = 4096)]
    pub render_project_frames: usize,
    /// Maximum time-addressed export length; frame requests are generated on demand.
    #[arg(long, default_value_t = 10_000_000)]
    pub render_export_frames: usize,
    #[arg(long, default_value_t = 268_435_456)]
    pub render_project_pixel_bytes: usize,
    #[command(flatten)]
    pub scene: SceneLimits,
    #[command(flatten)]
    pub surfaces: SurfaceLimits,
    #[command(flatten)]
    pub sources: MediaSourceLimits,
    #[command(flatten)]
    pub catalog: ProjectMediaCatalogLimits,
    #[command(flatten)]
    pub bundle: BundleLimits,
}

pub struct NativeProjectDocument {
    pub(crate) root: PathBuf,
    pub(crate) catalog: ProjectMediaCatalog,
    pub(crate) scene: SceneProject,
    pub(crate) limits: ProjectRenderLimits,
    pub authored_sha256: String,
    pub runtime_sha256: String,
}

impl NativeProjectDocument {
    /// Sample before admission so a font event during layout invalidates this snapshot.
    pub fn preview_font_generation(&self) -> u64 {
        if self.scene.text_sources().0.is_empty() && !self.catalog.has_svg() {
            0
        } else {
            aster_text::FontCatalog::poll_platform_changes()
        }
    }

    pub fn open(path: &Path, limits: ProjectRenderLimits) -> Result<Self, ProjectRenderError> {
        if !(32..=268_435_456).contains(&limits.render_project_input_bytes)
            || limits.render_project_frames == 0
            || limits.render_project_frames > 65_536
            || limits.render_export_frames == 0
            || limits.render_export_frames > 10_000_000
            || limits.render_project_pixel_bytes == 0
            || limits.render_project_pixel_bytes > 1_073_741_824
        {
            return Err(ProjectRenderError::Invalid(
                "bounded project bytes and frame count required".into(),
            ));
        }
        let file = if path.is_dir() {
            path.join("project.json")
        } else {
            path.to_path_buf()
        }
        .canonicalize()?;
        let root = file
            .parent()
            .ok_or_else(|| ProjectRenderError::Invalid("project parent absent".into()))?
            .to_path_buf();
        let input = File::open(&file)?;
        if !input.metadata()?.is_file()
            || input.metadata()?.len() > limits.render_project_input_bytes as u64
        {
            return Err(ProjectRenderError::Invalid(
                "project exceeds byte budget".into(),
            ));
        }
        let mut bytes = Vec::new();
        input
            .take(limits.render_project_input_bytes as u64 + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() > limits.render_project_input_bytes {
            return Err(ProjectRenderError::Invalid(
                "project grew past byte budget".into(),
            ));
        }
        let digest = format!("{:x}", Sha256::digest(&bytes));
        Ok(Self {
            root,
            catalog: ProjectMediaCatalog::from_slice(&bytes, &limits.catalog)?,
            scene: SceneProject::compile_document(
                &bytes,
                &limits.scene,
                &EvaluationLimits::default(),
                &ExpressionLimits::default(),
            )?,
            authored_sha256: digest.clone(),
            runtime_sha256: digest,
            limits,
        })
    }

    /// Derive the exposure layouts from the same fonts that will produce the GPU glyphs.
    /// Capture jobs resolve every style before rendering so later font changes cannot alter them.
    pub fn prepare_text(
        &self,
        context: &mut ResourceRequestContext,
        freeze: bool,
    ) -> Result<Option<crate::NativeProjectText>, ProjectRenderError> {
        context.layouts.clear();
        if self.scene.text_sources().0.is_empty() {
            return Ok(None);
        }
        let fonts = crate::NativeProjectText::discover_platform(
            self,
            &Default::default(),
            Default::default(),
        )?;
        let mut engine = crate::NativeProjectText::new(self, fonts)?;
        if freeze {
            engine.freeze(self, &context.locale)?;
        }
        context.layouts = engine.layouts(self, &context.locale)?;
        Ok(Some(engine))
    }

    pub fn query(
        &self,
        composition_id: &str,
        time: f64,
        ids: &[String],
        pick_boxes: bool,
        instances: bool,
    ) -> Result<aster_eval::SceneQuery, ProjectRenderError> {
        Ok(self
            .scene
            .query(composition_id, time, ids, pick_boxes, instances)?)
    }

    pub fn resource_requests(
        &self,
        frame: &FramePlanRequest,
        context: &ResourceRequestContext,
    ) -> Result<ProjectResourceRequests, ProjectRenderError> {
        Ok(self
            .scene
            .project_resource_requests(frame, context, &self.limits.surfaces)?)
    }
}

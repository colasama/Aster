use crate::ir::IrArgs;
use aster_render_project::{NativeProjectDocument, ProjectRenderLimits, RenderManifest};
use clap::Args;
use std::{path::PathBuf, process::ExitCode};

#[derive(Debug, Args)]
pub(crate) struct FreezeArgs {
    #[arg(long)]
    project: PathBuf,
    #[arg(long)]
    composition: String,
    /// Explicitly approved generator manifests. Their paths are not carried by the bundle.
    #[arg(long)]
    plugin: Vec<PathBuf>,
    #[arg(long, default_value = "en-US")]
    locale: String,
    #[command(flatten)]
    limits: ProjectRenderLimits,
}

impl FreezeArgs {
    pub fn run(self) -> Result<ExitCode, Box<dyn std::error::Error>> {
        if !self.project.is_dir() {
            return Err("freeze requires a saved project directory".into());
        }
        let document = NativeProjectDocument::open(&self.project, self.limits)?;
        let manifest =
            RenderManifest::capture(&document, &self.composition, &self.locale, &self.plugin)?;
        let bytes = serde_json::to_vec_pretty(&manifest)?;
        if bytes.len() > aster_render_ir::DecodeLimits::default().max_container_bytes {
            return Err("render manifest exceeds read budget".into());
        }
        IrArgs::publish(&self.project.join("render-manifest.json"), &bytes)?;
        Ok(ExitCode::SUCCESS)
    }
}

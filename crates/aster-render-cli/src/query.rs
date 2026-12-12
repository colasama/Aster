use crate::preview_transport::PreviewReply;
use aster_render_project::{NativeProjectDocument, ProjectRenderLimits};
use clap::Args;
use std::{io, path::PathBuf, process::ExitCode};

#[derive(Debug, Args)]
pub(crate) struct QueryArgs {
    #[arg(long)]
    project: PathBuf,
    #[arg(long)]
    composition: String,
    #[arg(long, default_value_t = 0.0, allow_negative_numbers = true)]
    time: f64,
    #[arg(long, default_value_t = 0)]
    revision: u64,
    /// Repeat for each desired layer. Omit to inspect visibility alone.
    #[arg(long)]
    layer: Vec<String>,
    #[arg(long)]
    pick_boxes: bool,
    #[arg(long)]
    instances: bool,
    #[command(flatten)]
    limits: ProjectRenderLimits,
}

impl QueryArgs {
    pub fn run(self) -> Result<ExitCode, Box<dyn std::error::Error>> {
        let document = NativeProjectDocument::open(&self.project, self.limits)?;
        let query = document.query(
            &self.composition,
            self.time,
            &self.layer,
            self.pick_boxes,
            self.instances,
        )?;
        PreviewReply::Geometry {
            generation: 1,
            revision: self.revision,
            time: self.time,
            composition_id: self.composition,
            query,
        }
        .write(&mut io::BufWriter::new(io::stdout().lock()))?;
        Ok(ExitCode::SUCCESS)
    }
}

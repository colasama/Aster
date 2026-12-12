mod bundle;
mod compare;
#[cfg(all(test, windows))]
mod encoder_qualification;
mod export_image_receipts;
mod export_images;
mod export_project;
mod export_witness;
mod freeze;
mod ir;
mod native_stills;
mod native_textures;
mod plan_diff;
mod plan_input;
mod plan_project;
mod prepare_rasters;
mod prepare_resources;
#[cfg(windows)]
mod preview_guard;
#[cfg(any(windows, target_os = "macos"))]
mod preview_plan;
#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
mod preview_project;
#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
mod preview_transport;
mod project_capture;
mod project_runtime;
#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
mod query;
mod render_input;
mod render_plan;
mod render_project;
mod sample;
mod sample_pixels;
mod serve;
mod text_layout;
mod text_raster;

use std::process::ExitCode;

use clap::{Parser, Subcommand};
use serde::Serialize;

use compare::CompareArgs;

#[derive(Parser)]
#[command(version, about = "Aster renderer verification tools")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    #[cfg(windows)]
    #[command(hide = true)]
    PreviewHandleGuard(preview_guard::PreviewGuardArgs),
    /// Record a portable manifest for an already materialized native project.
    Freeze(Box<freeze::FreezeArgs>),
    /// Export native project frames as PNG images or hardware-encoded MP4 with optional audio.
    Export(Box<export_project::ExportProjectArgs>),
    /// Inspect time-addressed visibility and selection geometry without opening a GPU.
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    Query(Box<query::QueryArgs>),
    /// Render a bounded sequence of measured samples or a labeled PNG contact sheet.
    Sample(Box<sample::SampleArgs>),
    /// Compare lossless RGBA pixels against a fixed tolerance profile.
    Compare(CompareArgs),
    /// Generate schemas and round-trip the bounded partial frame-plan transport.
    Ir(ir::IrArgs),
    /// Execute a complete supplied frame on a native GPU, with optional diagnostic PNG output.
    RenderPlan(Box<render_plan::RenderPlanArgs>),
    /// Present a supplied native frame through bounded shared GPU leases to a trusted host.
    #[cfg(any(windows, target_os = "macos"))]
    PreviewPlan(Box<preview_plan::PreviewPlanArgs>),
    /// Evaluate a project at requested times and publish GPU-resident preview frames.
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    PreviewProject(Box<preview_project::PreviewProjectArgs>),
    /// Evaluate admitted projects and execute native frames without supplied plans.
    RenderProject(Box<render_project::RenderProjectArgs>),
    /// Evaluate a project snapshot in Rust and publish an authenticated frame bundle.
    PlanProject(Box<plan_project::PlanProjectArgs>),
    /// Prepare retained raster requests using native scene, clock and exposure evaluation.
    PrepareRasters(Box<prepare_rasters::PrepareRastersArgs>),
    /// Prepare ordered root and recursive resources from native project evaluation.
    PrepareResources(Box<prepare_resources::PrepareResourcesArgs>),
    /// Compare authenticated plan structure and typed numeric payloads.
    PlanDiff(Box<plan_diff::PlanDiffArgs>),
    /// Exchange bounded controls and binary supplied-frame resources with the application host.
    Serve(Box<serve::ServeArgs>),
    /// Observe bounded native text shaping and line layout without producing raster pixels.
    TextLayout(Box<text_layout::TextLayoutArgs>),
}

#[derive(Serialize)]
struct Failure {
    schema_version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
    error: String,
}

impl Cli {
    fn run(self) -> Result<ExitCode, Box<dyn std::error::Error>> {
        match self.command {
            #[cfg(windows)]
            Command::PreviewHandleGuard(arguments) => arguments.run(),
            Command::Freeze(arguments) => arguments.run(),
            Command::Export(arguments) => arguments.run(),
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
            Command::Query(arguments) => arguments.run(),
            Command::Sample(arguments) => arguments.run(),
            Command::Compare(arguments) => arguments.run(),
            Command::Ir(arguments) => Ok(arguments.run()),
            Command::RenderPlan(arguments) => arguments.run(),
            #[cfg(any(windows, target_os = "macos"))]
            Command::PreviewPlan(arguments) => arguments.run(),
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
            Command::PreviewProject(arguments) => arguments.run(),
            Command::RenderProject(arguments) => arguments.run(),
            Command::PlanProject(arguments) => arguments.run(),
            Command::PrepareRasters(arguments) => arguments.run(),
            Command::PrepareResources(arguments) => arguments.run(),
            Command::PlanDiff(arguments) => arguments.run(),
            Command::Serve(arguments) => arguments.run(),
            Command::TextLayout(arguments) => arguments.run(),
        }
    }
}

fn main() -> ExitCode {
    match Cli::parse().run() {
        Ok(code) => code,
        Err(error) => {
            let failure = Failure {
                schema_version: 1,
                code: match error.downcast_ref::<aster_renderer::RenderError>() {
                    Some(aster_renderer::RenderError::NoHardwareAdapter) => Some("gpu_unavailable"),
                    _ => None,
                },
                error: error.to_string(),
            };
            match serde_json::to_string(&failure) {
                Ok(json) => println!("{json}"),
                Err(error) => eprintln!("Failed to serialize comparison error: {error}"),
            }
            ExitCode::from(2)
        }
    }
}

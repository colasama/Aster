use crate::{
    ir::IrArgs,
    project_capture::ProjectCapture,
    project_runtime::{ProjectAdmission, ProjectRuntimeArgs, ProjectScheduleAdmission},
    sample_pixels::{Measurements, Rect, Sheet},
};
use aster_eval::FramePlanRequest;
use aster_render_compare::{
    image::{ImageLimits, RgbaImage},
    png::PngCodec,
};
use aster_render_ir::DecodeLimits;
use aster_render_project::{NativeProjectDocument, ProjectFrameSettings};
use aster_video::CancellationToken;
use clap::Args;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    process::ExitCode,
};

#[derive(Debug, Args)]
pub(crate) struct SampleArgs {
    #[arg(long)]
    request: PathBuf,
    #[arg(long)]
    out: PathBuf,
    #[command(flatten)]
    runtime: ProjectRuntimeArgs,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    source: Source,
    sheet: Option<Sheet>,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Source {
    Project {
        project: PathBuf,
        project_sha256: String,
        frames: Vec<FramePlanRequest>,
        crop: Rect,
        settings: Box<ProjectFrameSettings>,
        plugins: Vec<PathBuf>,
        unavailable_generators: Vec<aster_eval::UnavailableGenerator>,
    },
    Reference {
        images: Vec<PathBuf>,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImageReceipt {
    width: u32,
    height: u32,
    sha256: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    request_sha256: String,
    samples: Vec<Measurements>,
    images: Vec<ImageReceipt>,
}

impl Report {
    fn write(
        &mut self,
        output: &mut ProjectCapture,
        image: &RgbaImage,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let bytes = PngCodec::encode(image)?;
        output.write(Path::new(&format!("{}.png", self.images.len())), &bytes)?;
        self.images.push(ImageReceipt {
            width: image.width,
            height: image.height,
            sha256: format!("{:x}", Sha256::digest(&bytes)),
        });
        Ok(())
    }
}

impl SampleArgs {
    pub fn run(self) -> Result<ExitCode, Box<dyn std::error::Error>> {
        let limits = DecodeLimits::default();
        let bytes = IrArgs::read_bounded(&self.request, &limits)?;
        let Request { source, sheet } = serde_json::from_slice(&bytes)?;
        let count = match &source {
            Source::Project { frames, .. } => frames.len(),
            Source::Reference { images } => images.len(),
        };
        if !(1..=64).contains(&count) || count > self.runtime.project.render_project_frames {
            return Err("invalid sample count".into());
        }
        let mut output =
            ProjectCapture::new(&self.out, if sheet.is_some() { 12 << 20 } else { 8 << 20 })?;
        output.ephemeral = true;
        let mut report = Report {
            request_sha256: format!("{:x}", Sha256::digest(&bytes)),
            samples: Vec::new(),
            images: Vec::new(),
        };
        let mut canvas = sheet
            .as_ref()
            .map(|sheet| sheet.canvas(count))
            .transpose()?;
        match source {
            Source::Project {
                project,
                project_sha256,
                frames,
                crop,
                mut settings,
                plugins,
                unavailable_generators,
            } => {
                if plugins.len() > 256
                    || unavailable_generators.len() > 256
                    || frames.iter().any(|frame| {
                        frame.target.width > 4096
                            || frame.target.height > 4096
                            || frame.render_target != frame.target
                    })
                {
                    return Err("invalid sample resources or dimensions".into());
                }
                let cancellation = CancellationToken::default();
                let document = NativeProjectDocument::open(&project, self.runtime.project.clone())?;
                if document.authored_sha256 != project_sha256 {
                    return Err("sample project changed after preparation".into());
                }
                let (mut session, _) = self.runtime.open_admitted(
                    document,
                    ProjectAdmission::Schedule(ProjectScheduleAdmission {
                        frames: frames.clone(),
                        unavailable_generators,
                    }),
                    &mut settings,
                    &plugins,
                    None,
                    &cancellation,
                )?;
                let mut previous = None;
                for (index, frame) in frames.iter().enumerate() {
                    let prepared = session.prepare(frame, &settings, &cancellation, None)?;
                    let rendered = session.render(&prepared, &cancellation)?;
                    let pixels = session.gpu.renderer.read_rgba(&rendered)?;
                    let image = crop.crop(RgbaImage::new(
                        rendered.size.width,
                        rendered.size.height,
                        pixels,
                    )?)?;
                    let active = session
                        .query(&frame.composition_id, frame.time, &[], false)?
                        .active_layer_count;
                    report
                        .samples
                        .push(Measurements::measure(&image, previous.as_ref(), active));
                    if let (Some(layout), Some(canvas)) = (&sheet, &mut canvas) {
                        layout.place(index, canvas, &image)?;
                    } else {
                        report.write(&mut output, &image)?;
                    }
                    previous = Some(image);
                }
            }
            Source::Reference { images } => {
                let layout = sheet.as_ref().ok_or("reference sheet layout absent")?;
                let canvas = canvas.as_mut().ok_or("reference sheet canvas absent")?;
                let mut budget = ImageLimits {
                    max_pixels: 2048 * 2048,
                    max_file_bytes: 12 << 20,
                };
                for (index, path) in images.iter().enumerate() {
                    let bytes = IrArgs::read_bounded(path, &limits)?;
                    let image = PngCodec::decode(&bytes, &budget)?;
                    budget.max_file_bytes -= bytes.len();
                    layout.place(index, canvas, &image)?;
                }
            }
        }
        if let Some(image) = &canvas {
            report.write(&mut output, image)?;
        }
        let receipt = serde_json::to_string(&report)?;
        output.finish()?;
        println!("{receipt}");
        Ok(ExitCode::SUCCESS)
    }
}

use aster_render::AdapterDiagnostics;
use aster_render_compare::{image::RgbaImage, png::PngCodec};
use aster_render_ir::Extent2d;
#[cfg(windows)]
use aster_renderer::PreviewConsumer;
#[cfg(any(windows, target_os = "macos"))]
use aster_renderer::SharedPreviewFrame;
use aster_renderer::{NativeRenderer, RenderedFrame};
use clap::Args;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
    process::ExitCode,
    time::Instant,
};

#[derive(Debug, Args)]
pub(crate) struct PreviewTransportArgs {
    /// Supplied only by the trusted main process which imports the shared texture.
    #[arg(long)]
    consumer_pid: u32,
    #[cfg(target_os = "macos")]
    #[arg(long, required_unless_present = "preview_readback")]
    mach_service: Option<String>,
    #[command(flatten)]
    pub delivery: PreviewDelivery,
    #[arg(long, default_value_t = 4096)]
    max_control_bytes: usize,
    #[arg(long, default_value_t = 5000)]
    handle_guard_timeout_ms: u64,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum PreviewSource {
    #[cfg(any(windows, target_os = "macos"))]
    Plan { sha256: String },
    Project {
        authored_sha256: String,
        runtime_sha256: String,
        scope: String,
        revision: u64,
        composition_id: String,
    },
}

#[derive(Clone, Serialize)]
pub(crate) struct PreviewDescription {
    pub adapter: AdapterDiagnostics,
    pub width: u32,
    pub height: u32,
    pub source: PreviewSource,
    #[serde(rename = "fontGeneration")]
    pub font_generation: u64,
    #[serde(rename = "caretLayout", skip_serializing_if = "Option::is_none")]
    pub caret_layout: Option<aster_render_project::NativeTextCaretLayout>,
}

pub(crate) trait PreviewProducer {
    fn describe(&self) -> Result<PreviewDescription, Box<dyn std::error::Error>>;
    fn render(
        &mut self,
        time: Option<f64>,
        capture: bool,
    ) -> Result<PreviewProducedFrame, Box<dyn std::error::Error>>;
    fn query(
        &self,
        _composition_id: &str,
        _time: f64,
        _ids: &[String],
        _pick_boxes: bool,
    ) -> Result<aster_eval::SceneQuery, Box<dyn std::error::Error>> {
        Err("fixed preview source cannot be queried".into())
    }
    fn apply_changes(
        &mut self,
        _revision: u64,
        _payload: &[u8],
    ) -> Result<(), Box<dyn std::error::Error>> {
        Err("fixed preview source cannot be updated".into())
    }
    fn replace(
        &mut self,
        _project: &Path,
        _request: &Path,
    ) -> Result<(), Box<dyn std::error::Error>> {
        Err("fixed preview source cannot be replaced".into())
    }
}

#[derive(Serialize)]
pub(crate) struct PreviewFrameTimings {
    pub prepare_ms: f64,
    pub preparation: aster_render_project::ProjectPreparationTimings,
    pub raster_ms: f64,
    pub render_ms: f64,
    pub share_ms: f64,
}

#[derive(Clone, Copy, Debug, Args)]
pub(crate) struct PreviewDelivery {
    #[arg(long, default_value_t = 2)]
    slots: u32,
    /// Deliver the completed GPU frame as a bounded binary payload. Default on Linux.
    #[arg(long, default_value_t = cfg!(target_os = "linux"))]
    preview_readback: bool,
}

pub(crate) enum PreviewSurface {
    #[cfg(any(windows, target_os = "macos"))]
    Shared(SharedPreviewFrame),
    Readback {
        size: Extent2d,
        rgba: Vec<u8>,
    },
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Transfer {
    #[cfg(windows)]
    Windows {
        nt_handle: Vec<u8>,
    },
    #[cfg(target_os = "macos")]
    Mac {
        surface_sequence: u64,
    },
    Readback {
        rgba_bytes: usize,
    },
}

enum Lease {
    #[cfg(windows)]
    Windows {
        _frame: aster_renderer::RemotePreviewFrame,
    },
    #[cfg(target_os = "macos")]
    Mac {
        _frame: SharedPreviewFrame,
    },
    Readback,
}

impl PreviewDelivery {
    pub fn prepare(
        &self,
        renderer: &mut NativeRenderer,
        size: Extent2d,
    ) -> Result<(), Box<dyn std::error::Error>> {
        if self.preview_readback {
            let pixels = u64::from(size.width) * u64::from(size.height);
            if size.width.max(size.height) > 16384 || !(1..=16_777_216).contains(&pixels) {
                return Err("preview readback requires a positive extent within 64 MiB".into());
            }
            return Ok(());
        }
        #[cfg(any(windows, target_os = "macos"))]
        renderer.prepare_shared_preview(size, self.slots)?;
        #[cfg(target_os = "linux")]
        let _ = renderer;
        Ok(())
    }

    pub fn present(
        &self,
        renderer: &mut NativeRenderer,
        frame: &RenderedFrame,
        capture: bool,
    ) -> Result<PreviewSurface, Box<dyn std::error::Error>> {
        #[cfg(any(windows, target_os = "macos"))]
        if !capture && !self.preview_readback {
            return Ok(PreviewSurface::Shared(renderer.share_preview(frame)?));
        }
        if !capture && !self.preview_readback {
            return Err("no preview delivery mode".into());
        }
        Ok(PreviewSurface::Readback {
            size: frame.size,
            rgba: renderer.read_rgba(frame)?,
        })
    }

    pub fn release(&self, renderer: &mut NativeRenderer) -> Result<(), Box<dyn std::error::Error>> {
        #[cfg(any(windows, target_os = "macos"))]
        if !self.preview_readback {
            renderer.release_shared_preview()?;
        }
        #[cfg(target_os = "linux")]
        let _ = renderer;
        Ok(())
    }
}

pub(crate) struct PreviewProducedFrame {
    pub surface: PreviewSurface,
    pub timings: Option<PreviewFrameTimings>,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum CaptureFormat {
    Rgba,
    Png,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum PreviewCommand {
    Capture {
        generation: u64,
        time: f64,
        format: CaptureFormat,
    },
    Present {
        sequence: u64,
        generation: u64,
        time: Option<f64>,
        query: Option<Vec<String>>,
    },
    Query {
        generation: u64,
        time: f64,
        composition_id: Option<String>,
        query: Vec<String>,
        #[serde(default, rename = "pickBoxes")]
        pick_boxes: bool,
    },
    ApplyChanges {
        generation: u64,
        base_generation: u64,
        base_revision: u64,
        revision: u64,
        bytes: usize,
    },
    Replace {
        generation: u64,
        project: PathBuf,
        request: PathBuf,
    },
    Release {
        sequence: u64,
    },
    FontGeneration {},
    Shutdown {},
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum PreviewReply<'a> {
    Capture {
        generation: u64,
        time: f64,
        format: CaptureFormat,
        bytes: usize,
    },
    Ready {
        schema_version: u32,
        generation: u64,
        slots: u32,
        #[serde(flatten)]
        description: &'a PreviewDescription,
    },
    Frame {
        sequence: u64,
        generation: u64,
        time: Option<f64>,
        #[serde(flatten)]
        transfer: Transfer,
        render_and_share_ms: f64,
        #[serde(skip_serializing_if = "Option::is_none")]
        timings: Option<PreviewFrameTimings>,
        #[serde(flatten)]
        query: Option<aster_eval::SceneQuery>,
    },
    Geometry {
        generation: u64,
        revision: u64,
        composition_id: String,
        time: f64,
        #[serde(flatten)]
        query: aster_eval::SceneQuery,
    },
    Resync {
        generation: u64,
        reason: String,
    },
    Released {
        sequence: u64,
    },
    FontGeneration {
        generation: u64,
    },
    Stopped {},
}

impl PreviewReply<'_> {
    pub(crate) fn write(&self, output: &mut impl Write) -> Result<(), Box<dyn std::error::Error>> {
        serde_json::to_writer(&mut *output, self)?;
        output.write_all(b"\n")?;
        output.flush()?;
        Ok(())
    }
}

impl PreviewTransportArgs {
    pub fn serve(
        self,
        producer: &mut impl PreviewProducer,
    ) -> Result<ExitCode, Box<dyn std::error::Error>> {
        if !(64..=65_536).contains(&self.max_control_bytes)
            || !(1..=3).contains(&self.delivery.slots)
        {
            return Err("invalid preview transport limits".into());
        }
        #[cfg(windows)]
        let consumer = if self.delivery.preview_readback {
            None
        } else {
            Some(PreviewConsumer::open(
                self.consumer_pid,
                &std::env::current_exe()?,
                self.delivery.slots,
                self.max_control_bytes,
                std::time::Duration::from_millis(self.handle_guard_timeout_ms),
            )?)
        };
        let mut output = io::BufWriter::new(io::stdout().lock());
        let mut generation = 1;
        let mut description = producer.describe()?;
        let ready =
            |output: &mut io::BufWriter<_>, generation, description: &PreviewDescription| {
                PreviewReply::Ready {
                    schema_version: 1,
                    generation,
                    slots: self.delivery.slots,
                    description,
                }
                .write(output)
            };
        ready(&mut output, generation, &description)?;
        let mut reader = io::BufReader::new(io::stdin().lock());
        let mut leases = BTreeMap::new();
        let mut latest = 0;
        loop {
            let mut bytes = Vec::new();
            let count = reader
                .by_ref()
                .take(self.max_control_bytes as u64 + 1)
                .read_until(b'\n', &mut bytes)?;
            if count == 0 {
                return Ok(ExitCode::SUCCESS);
            }
            if count > self.max_control_bytes || bytes.last() != Some(&b'\n') {
                return Err("preview control exceeds limit or is incomplete".into());
            }
            match serde_json::from_slice::<PreviewCommand>(&bytes)? {
                PreviewCommand::Query {
                    generation: requested,
                    time,
                    composition_id,
                    query,
                    pick_boxes,
                } => {
                    let reply = match &description.source {
                        PreviewSource::Project {
                            composition_id: current,
                            revision,
                            ..
                        } if generation == requested => {
                            let composition_id = composition_id.unwrap_or_else(|| current.clone());
                            match producer.query(&composition_id, time, &query, pick_boxes) {
                                Ok(query) => PreviewReply::Geometry {
                                    generation,
                                    time,
                                    composition_id,
                                    revision: *revision,
                                    query,
                                },
                                Err(error) => PreviewReply::Resync {
                                    generation,
                                    reason: error.to_string(),
                                },
                            }
                        }
                        _ => PreviewReply::Resync {
                            generation,
                            reason: "query requires the current project generation".into(),
                        },
                    };
                    reply.write(&mut output)?;
                }
                PreviewCommand::Present {
                    sequence,
                    generation: requested,
                    time,
                    query,
                } => {
                    if requested != generation
                        || sequence <= latest
                        || leases.len() >= self.delivery.slots as usize
                        || time.is_some_and(|t| !t.is_finite())
                    {
                        return Err(
                            "stale preview sequence, invalid time or exhausted surface leases"
                                .into(),
                        );
                    }
                    let started = Instant::now();
                    let query = match (&description.source, time, query) {
                        (PreviewSource::Project { composition_id, .. }, Some(time), Some(ids)) => {
                            Some(producer.query(composition_id, time, &ids, false)?)
                        }
                        (_, _, None) => None,
                        _ => return Err("frame query requires a timed project frame".into()),
                    };
                    let produced = producer.render(time, false)?;
                    let extent = Extent2d {
                        width: description.width,
                        height: description.height,
                    };
                    let (transfer, lease, pixels) = match produced.surface {
                        #[cfg(any(windows, target_os = "macos"))]
                        PreviewSurface::Shared(shared) => {
                            if shared.size() != extent {
                                return Err("preview generation extent changed".into());
                            }
                            #[cfg(windows)]
                            {
                                let remote = consumer
                                    .as_ref()
                                    .ok_or("missing handle guard")?
                                    .transfer(shared)?;
                                (
                                    Transfer::Windows {
                                        nt_handle: remote.handle_bytes(),
                                    },
                                    Lease::Windows { _frame: remote },
                                    None,
                                )
                            }
                            #[cfg(target_os = "macos")]
                            {
                                shared.surface().send(
                                    self.mach_service.as_deref().ok_or("missing Mach service")?,
                                    sequence,
                                )?;
                                (
                                    Transfer::Mac {
                                        surface_sequence: sequence,
                                    },
                                    Lease::Mac { _frame: shared },
                                    None,
                                )
                            }
                        }
                        PreviewSurface::Readback { size, rgba } => {
                            if !self.delivery.preview_readback
                                || size != extent
                                || rgba.len() > 64 << 20
                                || rgba.len() as u64
                                    != u64::from(size.width) * u64::from(size.height) * 4
                            {
                                return Err("invalid readback frame extent".into());
                            }
                            (
                                Transfer::Readback {
                                    rgba_bytes: rgba.len(),
                                },
                                Lease::Readback,
                                Some(rgba),
                            )
                        }
                    };
                    leases.insert(sequence, lease);
                    latest = sequence;
                    PreviewReply::Frame {
                        sequence,
                        generation,
                        time,
                        transfer,
                        render_and_share_ms: started.elapsed().as_secs_f64() * 1000.0,
                        timings: produced.timings,
                        query,
                    }
                    .write(&mut output)?;
                    if let Some(bytes) = pixels {
                        output.write_all(&bytes)?;
                        output.flush()?;
                    }
                }
                PreviewCommand::Capture {
                    generation: requested,
                    time,
                    format,
                } => {
                    let pixels = u64::from(description.width) * u64::from(description.height);
                    if requested != generation
                        || !time.is_finite()
                        || !(1..=67_108_864).contains(&pixels)
                    {
                        return Err("invalid capture generation, time or extent".into());
                    }
                    // An explicit capture reads the native target directly. It neither imports nor
                    // retires a shared texture and never depends on the state of the swapchain.
                    let produced = producer.render(Some(time), true)?;
                    let (size, rgba) = match produced.surface {
                        PreviewSurface::Readback { size, rgba } => (size, rgba),
                        #[cfg(any(windows, target_os = "macos"))]
                        PreviewSurface::Shared(_) => {
                            return Err("capture requires owned pixels".into());
                        }
                    };
                    if size.width != description.width
                        || size.height != description.height
                        || rgba.len() as u64 != pixels * 4
                    {
                        return Err("native capture extent differs".into());
                    }
                    let payload = match format {
                        CaptureFormat::Rgba => rgba,
                        CaptureFormat::Png => {
                            PngCodec::encode(&RgbaImage::new(size.width, size.height, rgba)?)?
                        }
                    };
                    PreviewReply::Capture {
                        generation,
                        time,
                        format,
                        bytes: payload.len(),
                    }
                    .write(&mut output)?;
                    output.write_all(&payload)?;
                    output.flush()?;
                }
                PreviewCommand::ApplyChanges {
                    generation: requested,
                    base_generation,
                    base_revision,
                    revision,
                    bytes,
                } => {
                    if !(1..=8 << 20).contains(&bytes) {
                        return Err("invalid preview change frame length".into());
                    }
                    // Drain the declared body before any recoverable rejection.
                    let mut payload = vec![0; bytes];
                    reader.read_exact(&mut payload)?;
                    let current = matches!(&description.source,
                        PreviewSource::Project { revision, .. } if *revision == base_revision)
                        && base_generation == generation
                        && generation.checked_add(1) == Some(requested)
                        && leases.is_empty();
                    let result = if current {
                        producer.apply_changes(revision, &payload)
                    } else {
                        Err("preview change requires current baseline and drained leases".into())
                    };
                    if let Err(error) = result {
                        PreviewReply::Resync {
                            generation,
                            reason: error.to_string().chars().take(512).collect(),
                        }
                        .write(&mut output)?;
                        continue;
                    }
                    description = producer.describe()?;
                    generation = requested;
                    ready(&mut output, generation, &description)?;
                }
                PreviewCommand::Replace {
                    generation: requested,
                    project,
                    request,
                } => {
                    let result =
                        if leases.is_empty() && generation.checked_add(1) == Some(requested) {
                            producer.replace(&project, &request)
                        } else {
                            Err("replacement requires drained leases and next generation".into())
                        };
                    if let Err(error) = result {
                        PreviewReply::Resync {
                            generation,
                            reason: error.to_string().chars().take(512).collect(),
                        }
                        .write(&mut output)?;
                        continue;
                    }
                    description = producer.describe()?;
                    generation = requested;
                    ready(&mut output, generation, &description)?;
                }
                PreviewCommand::Release { sequence } => {
                    if leases.remove(&sequence).is_none() {
                        return Err("unknown or already released preview sequence".into());
                    }
                    PreviewReply::Released { sequence }.write(&mut output)?;
                }
                PreviewCommand::FontGeneration {} => {
                    PreviewReply::FontGeneration {
                        generation: aster_text::FontCatalog::poll_platform_changes(),
                    }
                    .write(&mut output)?;
                }
                PreviewCommand::Shutdown {} => {
                    if !leases.is_empty() {
                        return Err("preview shutdown requires all consumer releases".into());
                    }
                    PreviewReply::Stopped {}.write(&mut output)?;
                    return Ok(ExitCode::SUCCESS);
                }
            }
        }
    }
}

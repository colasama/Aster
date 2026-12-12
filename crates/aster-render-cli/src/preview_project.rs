use crate::{
    ir::IrArgs,
    preview_transport::{
        PreviewDescription, PreviewFrameTimings, PreviewProducedFrame, PreviewProducer,
        PreviewSource, PreviewTransportArgs,
    },
    project_runtime::{ProjectPreviewAdmission, ProjectRuntimeArgs},
};
use aster_eval::FramePlanRequest;
use aster_render_ir::DecodeLimits;
use aster_render_project::{
    NativeProjectDocument, NativeProjectSession, NativeProjectText, ProjectFrameSettings,
};
use aster_renderer::NativeRenderer;
use aster_video::CancellationToken;
use clap::Args;
use serde::Deserialize;
use std::{
    path::{Path, PathBuf},
    process::ExitCode,
    time::Instant,
};

#[derive(Debug, Args)]
pub(crate) struct PreviewProjectArgs {
    #[arg(long)]
    project: PathBuf,
    /// Immutable composition identity, target and rendering settings.
    #[arg(long)]
    request: PathBuf,
    #[arg(long, default_value_t = 4096)]
    max_preview_plugins: usize,
    #[command(flatten)]
    transport: PreviewTransportArgs,
    #[command(flatten)]
    runtime: ProjectRuntimeArgs,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PreviewConfiguration {
    frame: FramePlanRequest,
    settings: ProjectFrameSettings,
    #[serde(default, rename = "editingLayerId")]
    editing_layer_id: Option<String>,
    #[serde(default)]
    plugins: Vec<PathBuf>,
    #[serde(default, rename = "unavailableGenerators")]
    unavailable_generators: Vec<aster_eval::UnavailableGenerator>,
}

struct ProjectPreviewState {
    session: NativeProjectSession,
    configuration: PreviewConfiguration,
    description: PreviewDescription,
}

struct PreviewProjectSession {
    runtime: ProjectRuntimeArgs,
    max_plugins: usize,
    delivery: crate::preview_transport::PreviewDelivery,
    state: Option<ProjectPreviewState>,
    cancellation: CancellationToken,
}

impl PreviewProjectArgs {
    pub fn run(self) -> Result<ExitCode, Box<dyn std::error::Error>> {
        let mut producer = PreviewProjectSession {
            runtime: self.runtime,
            max_plugins: self.max_preview_plugins,
            delivery: self.transport.delivery,
            state: None,
            cancellation: CancellationToken::default(),
        };
        producer.replace(&self.project, &self.request)?;
        let result = self.transport.serve(&mut producer);
        if let Some(state) = &mut producer.state {
            producer.delivery.release(&mut state.session.gpu.renderer)?;
        }
        result
    }
}

impl PreviewProjectSession {
    fn open(
        &self,
        project: &Path,
        mut configuration: PreviewConfiguration,
        renderer: Option<NativeRenderer>,
        text: Option<NativeProjectText>,
    ) -> Result<ProjectPreviewState, Box<dyn std::error::Error>> {
        let document = NativeProjectDocument::open(project, self.runtime.project.clone())?;
        let font_generation = document.preview_font_generation();
        let (mut session, identity) = self.runtime.open_preview(
            document,
            ProjectPreviewAdmission {
                frame: configuration.frame.clone(),
                unavailable_generators: configuration.unavailable_generators.clone(),
            },
            &mut configuration.settings,
            &configuration.plugins,
            renderer,
            &self.cancellation,
        )?;
        session.reuse_preview_glyphs(text);
        let size = configuration.frame.target;
        self.delivery.prepare(&mut session.gpu.renderer, size)?;
        let description = PreviewDescription {
            font_generation,
            caret_layout: session.text_caret_layout(
                &configuration.frame.composition_id,
                configuration.editing_layer_id.as_deref(),
                &configuration.settings.resources.locale,
            )?,
            adapter: session.gpu.renderer.diagnostics.clone(),
            width: size.width,
            height: size.height,
            source: PreviewSource::Project {
                authored_sha256: identity.authored_sha256,
                runtime_sha256: identity.runtime_sha256,
                scope: configuration.frame.snapshot_scope.clone(),
                revision: configuration.frame.project_revision,
                composition_id: configuration.frame.composition_id.clone(),
            },
        };
        Ok(ProjectPreviewState {
            session,
            configuration,
            description,
        })
    }
}

impl PreviewProducer for PreviewProjectSession {
    fn describe(&self) -> Result<PreviewDescription, Box<dyn std::error::Error>> {
        Ok(self
            .state
            .as_ref()
            .ok_or("preview snapshot is not open")?
            .description
            .clone())
    }

    fn query(
        &self,
        composition_id: &str,
        time: f64,
        ids: &[String],
    ) -> Result<aster_eval::SceneQuery, Box<dyn std::error::Error>> {
        let state = self.state.as_ref().ok_or("preview snapshot is not open")?;
        if ids.len() > 64 {
            return Err("selection query exceeds 64 layers".into());
        }
        let result = state.session.query(composition_id, time, ids)?;
        if serde_json::to_vec(&result)?.len() > 1_800_000 {
            return Err("selection reply exceeds transport budget".into());
        }
        Ok(result)
    }

    fn apply_changes(
        &mut self,
        revision: u64,
        payload: &[u8],
    ) -> Result<(), Box<dyn std::error::Error>> {
        let state = self.state.as_mut().ok_or("preview snapshot is not open")?;
        let description = &mut state.description;
        if description.font_generation != 0
            && description.font_generation != aster_text::FontCatalog::poll_platform_changes()
        {
            return Err("preview font catalog changed".into());
        }
        let update = state.session.apply_preview_changes(
            &mut state.configuration.frame,
            &mut state.configuration.settings,
            revision,
            payload,
        )?;
        description.caret_layout = update.caret_layout;
        match &mut description.source {
            PreviewSource::Project {
                runtime_sha256,
                revision: current,
                ..
            } => {
                *runtime_sha256 = update.runtime_sha256;
                *current = revision;
            }
            #[cfg(any(windows, target_os = "macos"))]
            PreviewSource::Plan { .. } => unreachable!("project producer owns a project"),
        }
        Ok(())
    }

    fn replace(
        &mut self,
        project: &Path,
        request: &Path,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let limits = DecodeLimits {
            max_container_bytes: self.runtime.project.render_project_input_bytes,
            ..DecodeLimits::default()
        };
        if !(32..=67_108_864).contains(&limits.max_container_bytes) {
            return Err("invalid preview configuration budget".into());
        }
        let configuration: PreviewConfiguration =
            serde_json::from_slice(&IrArgs::read_bounded(request, &limits)?)?;
        if self.max_plugins > 4096
            || configuration
                .plugins
                .len()
                .saturating_add(configuration.unavailable_generators.len())
                > self.max_plugins
        {
            return Err("preview plugin count exceeds limit".into());
        }
        let (renderer, text) = match self.state.take() {
            Some(state) => {
                let (device, text) = state.session.take_preview_resources();
                // Drained same-size snapshots retain the device, shader caches and shared pool.
                // Resizing retires the entire old allocation generation before admitting a new one.
                let renderer = (state.configuration.frame.target == configuration.frame.target)
                    .then_some(device);
                (renderer, text)
            }
            None => (None, None),
        };
        self.state = Some(self.open(project, configuration, renderer, text)?);
        Ok(())
    }

    fn render(
        &mut self,
        time: Option<f64>,
        capture: bool,
    ) -> Result<PreviewProducedFrame, Box<dyn std::error::Error>> {
        let state = self.state.as_mut().ok_or("preview snapshot is not open")?;
        let mut frame = state.configuration.frame.clone();
        frame.time = time.ok_or("project preview requires an explicit time")?;
        let started = Instant::now();
        let prepared = state.session.prepare(
            &frame,
            &state.configuration.settings,
            &self.cancellation,
            None,
        )?;
        let raster_ms = prepared.timings.raster_text_ms;
        let prepare_ms = started.elapsed().as_secs_f64() * 1000.0;
        let started = Instant::now();
        let rendered = state.session.render(&prepared, &self.cancellation)?;
        let render_ms = started.elapsed().as_secs_f64() * 1000.0;
        let started = Instant::now();
        let surface = self
            .delivery
            .present(&mut state.session.gpu.renderer, &rendered, capture)?;
        Ok(PreviewProducedFrame {
            surface,
            timings: Some(PreviewFrameTimings {
                prepare_ms,
                raster_ms,
                render_ms,
                share_ms: started.elapsed().as_secs_f64() * 1000.0,
            }),
        })
    }
}

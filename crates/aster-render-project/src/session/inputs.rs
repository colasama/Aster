use super::*;

/// CPU products retain immutable pixels and glyph leases without allocating render targets.
pub(super) struct PreparedProjectInputs {
    pub files: crate::ProjectFileMediaFrame,
    pub text: crate::ProjectTextFrame,
    pub timings: crate::ProjectPreparationTimings,
}

impl NativeProjectSession {
    pub(super) fn acquire_inputs(
        &mut self,
        frame: &FramePlanRequest,
        context: &ResourceRequestContext,
        cancellation: &CancellationToken,
        manifest: Option<&Path>,
    ) -> Result<PreparedProjectInputs, ProjectRenderError> {
        let started = Instant::now();
        let files = self.files.acquire(frame, context, true, cancellation)?;
        let mut timings = crate::ProjectPreparationTimings {
            file_media_ms: started.elapsed().as_secs_f64() * 1000.0,
            ..Default::default()
        };
        let phase = Instant::now();
        let mut imported_raster_ms = 0.0;
        let acquire_rasters = |requests: &ProjectResourceRequests| {
            let start = Instant::now();
            let result = match manifest {
                Some(path) => ProjectRasterFrame::load(
                    path,
                    requests,
                    &self.files.document.limits,
                    cancellation,
                ),
                None => self.files.acquire_rasters(requests, context, cancellation),
            };
            imported_raster_ms = start.elapsed().as_secs_f64() * 1000.0;
            result
        };
        let pixel_budget = self.files.document.limits.render_project_pixel_bytes;
        let text = if let Some(engine) = &mut self.text {
            engine.acquire(
                &self.files.document,
                &files.requests,
                context,
                pixel_budget,
                acquire_rasters,
            )?
        } else {
            let mut acquire_rasters = acquire_rasters;
            let rasters = acquire_rasters(&files.requests)?;
            rasters.validate(&files.requests, pixel_budget)?;
            crate::ProjectTextFrame {
                rasters,
                native: Vec::new(),
                routes: Vec::new(),
            }
        };
        timings.raster_text_ms = phase.elapsed().as_secs_f64() * 1000.0;
        timings.imported_raster_ms = imported_raster_ms;
        timings.total_ms = started.elapsed().as_secs_f64() * 1000.0;
        Ok(PreparedProjectInputs {
            files,
            text,
            timings,
        })
    }
}

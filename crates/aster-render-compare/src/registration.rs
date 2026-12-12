//! Translation checks measure the original pixels; they never align comparison inputs.

mod refinement;
mod sparse;
mod spectrum;
#[cfg(test)]
mod tests;

use serde::Serialize;

use crate::{error::CompareError, image::RgbaImage};
use refinement::CorrelationPeak;
use spectrum::{ImageSignal, PhaseSpectrum};

#[derive(Clone, Debug)]
pub struct RegistrationOptions {
    pub max_working_bytes: usize,
    pub upsample_factor: u32,
    pub taper_fraction: f64,
    pub relative_spectral_floor: f64,
    pub minimum_rms: f64,
    pub maximum_sparse_fraction: f64,
    pub minimum_sparse_pixels: usize,
    pub minimum_sparse_coherence: f64,
    pub minimum_axis_ratio: f64,
    pub minimum_active_frequencies: usize,
    pub minimum_peak_ratio: f64,
    pub minimum_psr: f64,
    pub minimum_coherence: f64,
    pub minimum_window_energy_fraction: f64,
    pub peak_exclusion_radius: usize,
}

impl Default for RegistrationOptions {
    fn default() -> Self {
        Self {
            max_working_bytes: 1024 * 1024 * 1024,
            upsample_factor: 128,
            taper_fraction: 0.125,
            relative_spectral_floor: 0.001,
            minimum_rms: 1.0 / 255.0,
            maximum_sparse_fraction: 0.001,
            minimum_sparse_pixels: 32,
            minimum_sparse_coherence: 0.95,
            minimum_axis_ratio: 0.000_1,
            minimum_active_frequencies: 32,
            minimum_peak_ratio: 1.1,
            minimum_psr: 8.0,
            minimum_coherence: 0.2,
            minimum_window_energy_fraction: 0.25,
            peak_exclusion_radius: 3,
        }
    }
}

impl RegistrationOptions {
    fn validate(&self) -> Result<(), CompareError> {
        if !(16..=1024).contains(&self.upsample_factor)
            || !self.upsample_factor.is_power_of_two()
            || !(0.0..=1.0).contains(&self.taper_fraction)
            || !(0.0..1.0).contains(&self.relative_spectral_floor)
            || !self.minimum_rms.is_finite()
            || self.minimum_rms <= 0.0
            || !(0.0..=0.001).contains(&self.maximum_sparse_fraction)
            || self.maximum_sparse_fraction == 0.0
            || self.minimum_sparse_pixels < 32
            || !(0.95..1.0).contains(&self.minimum_sparse_coherence)
            || !(0.0..0.5).contains(&self.minimum_axis_ratio)
            || self.minimum_axis_ratio == 0.0
            || self.minimum_active_frequencies == 0
            || !self.minimum_peak_ratio.is_finite()
            || self.minimum_peak_ratio <= 1.0
            || !self.minimum_psr.is_finite()
            || self.minimum_psr <= 0.0
            || !(0.0..1.0).contains(&self.minimum_coherence)
            || self.minimum_coherence == 0.0
            || !(0.0..=1.0).contains(&self.minimum_window_energy_fraction)
            || self.minimum_window_energy_fraction == 0.0
            || self.peak_exclusion_radius == 0
        {
            return Err(CompareError::InvalidArgument(
                "invalid phase-correlation precision or quality configuration".to_owned(),
            ));
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RegistrationStatus {
    Measured,
    ExactIdentity,
    UniformReferenceEquivalence,
    Indeterminate,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct RegistrationShift {
    /// Translation to apply to the candidate to align it with the reference.
    pub dx: f64,
    pub dy: f64,
    pub distance: f64,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct RegistrationQuality {
    pub reference_rms: f64,
    pub candidate_rms: f64,
    pub reference_axis_ratio: f64,
    pub candidate_axis_ratio: f64,
    pub reference_window_energy_fraction: f64,
    pub candidate_window_energy_fraction: f64,
    pub active_frequencies: usize,
    pub spectral_bins: usize,
    pub peak_ratio: Option<f64>,
    pub peak_to_sidelobe_ratio: Option<f64>,
    pub peak_coherence: Option<f64>,
    pub sampling_step_px: f64,
    pub relative_spectral_floor: f64,
    pub taper_fraction: f64,
    pub working_bytes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub support_shift_disagreement: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sparse_support: Option<sparse::SparseRegistrationSupport>,
}

#[derive(Clone, Debug, Serialize)]
pub struct RegistrationReport {
    pub status: RegistrationStatus,
    pub shift: Option<RegistrationShift>,
    pub diagnostic: Option<String>,
    pub quality: RegistrationQuality,
}

impl RegistrationReport {
    pub(crate) fn apply_uniform_reference(&mut self, reference: &RgbaImage, candidate: &RgbaImage) {
        if self.status != RegistrationStatus::Indeterminate {
            return;
        }
        let Some(color) = reference.pixels.chunks_exact(4).next() else {
            return;
        };
        if color[3] != 255
            || !reference.pixels.chunks_exact(4).all(|pixel| pixel == color)
            || !candidate.pixels.chunks_exact(4).all(|pixel| {
                pixel[3] == color[3]
                    && pixel[..3]
                        .iter()
                        .zip(&color[..3])
                        .all(|(actual, expected)| actual.abs_diff(*expected) <= 1)
            })
        {
            return;
        }
        self.status = RegistrationStatus::UniformReferenceEquivalence;
        self.shift = None;
        self.diagnostic = Some(
            "translation is unobservable for an exactly uniform opaque reference; exhaustive RGB error <= 1 and identical alpha, with all other checks required independently".into(),
        );
    }

    fn indeterminate(diagnostic: impl Into<String>, quality: RegistrationQuality) -> Self {
        Self {
            status: RegistrationStatus::Indeterminate,
            shift: None,
            diagnostic: Some(diagnostic.into()),
            quality,
        }
    }
}

pub struct PhaseCorrelation;

impl PhaseCorrelation {
    pub fn measure(
        reference: &RgbaImage,
        candidate: &RgbaImage,
        options: &RegistrationOptions,
    ) -> Result<RegistrationReport, CompareError> {
        options.validate()?;
        reference.validate_pair(candidate)?;
        let report = Self::measure_spectrum(reference, candidate, options)?;
        if report.status != RegistrationStatus::Indeterminate {
            return Ok(report);
        }
        if (report.quality.reference_rms < options.minimum_rms
            || report.quality.candidate_rms < options.minimum_rms)
            && let Some(recovered) = Self::measure_sparse(reference, candidate, options)?
        {
            return Ok(recovered);
        }
        // A dominant repeating pattern can hide weaker distinguishing features, while a wide
        // taper can erase valid near-edge content. Retry with more signal only when the first
        // estimate is unobservable; retain every confidence and signal-quality requirement.
        let expanded = RegistrationOptions {
            taper_fraction: options.taper_fraction * 0.5,
            relative_spectral_floor: options.relative_spectral_floor * 0.1,
            ..options.clone()
        };
        let Some(mut verified) = Self::verify_shift(reference, candidate, expanded)? else {
            return Ok(report);
        };
        verified.diagnostic = Some(
            "expanded spectral support agrees across tapered and untapered phase estimates"
                .to_owned(),
        );
        Ok(verified)
    }

    // Tapering clipped features can bias a real translation toward zero. Trust a retry
    // only when an independent untapered phase estimate agrees.
    fn verify_shift(
        reference: &RgbaImage,
        candidate: &RgbaImage,
        mut options: RegistrationOptions,
    ) -> Result<Option<RegistrationReport>, CompareError> {
        let Some(tapered) = Self::measure_spectrum(reference, candidate, &options)?.shift else {
            return Ok(None);
        };
        options.taper_fraction = 0.0;
        let mut verified = Self::measure_spectrum(reference, candidate, &options)?;
        let Some(untapered) = verified.shift else {
            return Ok(None);
        };
        let disagreement = (tapered.dx - untapered.dx).hypot(tapered.dy - untapered.dy);
        if disagreement > 2.0 / f64::from(options.upsample_factor) {
            return Ok(None);
        }
        verified.quality.support_shift_disagreement = Some(disagreement);
        Ok(Some(verified))
    }

    fn measure_spectrum(
        reference: &RgbaImage,
        candidate: &RgbaImage,
        options: &RegistrationOptions,
    ) -> Result<RegistrationReport, CompareError> {
        let quality = RegistrationQuality {
            sampling_step_px: 1.0 / f64::from(options.upsample_factor),
            relative_spectral_floor: options.relative_spectral_floor,
            taper_fraction: options.taper_fraction,
            ..RegistrationQuality::default()
        };
        if reference.pixels == candidate.pixels {
            return Ok(RegistrationReport {
                status: RegistrationStatus::ExactIdentity,
                shift: Some(RegistrationShift {
                    dx: 0.0,
                    dy: 0.0,
                    distance: 0.0,
                }),
                diagnostic: Some(
                    "coordinate-wise RGBA identity; no phase estimate required".to_owned(),
                ),
                quality,
            });
        }
        let reference_signal = ImageSignal::analyze(reference, options.taper_fraction);
        let candidate_signal = ImageSignal::analyze(candidate, options.taper_fraction);
        let mut quality = RegistrationQuality {
            reference_rms: reference_signal.rms,
            candidate_rms: candidate_signal.rms,
            reference_axis_ratio: reference_signal.axis_ratio,
            candidate_axis_ratio: candidate_signal.axis_ratio,
            reference_window_energy_fraction: reference_signal.window_energy_fraction,
            candidate_window_energy_fraction: candidate_signal.window_energy_fraction,
            ..quality
        };
        if reference_signal.rms < options.minimum_rms || candidate_signal.rms < options.minimum_rms
        {
            return Ok(RegistrationReport::indeterminate(
                "insufficient spatial signal",
                quality,
            ));
        }
        if reference_signal.axis_ratio < options.minimum_axis_ratio
            || candidate_signal.axis_ratio < options.minimum_axis_ratio
        {
            return Ok(RegistrationReport::indeterminate(
                "translation is not observable in both axes",
                quality,
            ));
        }
        if reference_signal.window_energy_fraction < options.minimum_window_energy_fraction
            || candidate_signal.window_energy_fraction < options.minimum_window_energy_fraction
        {
            return Ok(RegistrationReport::indeterminate(
                "boundary taper removes too much of the spatial signal",
                quality,
            ));
        }
        let spectrum = PhaseSpectrum::build(
            reference,
            candidate,
            &reference_signal,
            &candidate_signal,
            options,
        )?;
        quality.working_bytes = spectrum.working_bytes;
        quality.spectral_bins = spectrum.values.len();
        quality.active_frequencies = spectrum.active_frequencies;
        if spectrum.active_frequencies < options.minimum_active_frequencies {
            return Ok(RegistrationReport::indeterminate(
                "insufficient common spectral support",
                quality,
            ));
        }
        let peak = CorrelationPeak::locate(&spectrum, options);
        quality.peak_ratio = Some(peak.ratio);
        quality.peak_to_sidelobe_ratio = Some(peak.psr);
        quality.peak_coherence = Some(peak.coherence);
        if peak.ratio < options.minimum_peak_ratio
            || peak.psr < options.minimum_psr
            || peak.coherence < options.minimum_coherence
        {
            return Ok(RegistrationReport::indeterminate(
                "ambiguous or weak phase-correlation peak",
                quality,
            ));
        }
        let (dx, dy) = peak.refine(&spectrum, options)?;
        if dx.abs() >= f64::from(reference.width) || dy.abs() >= f64::from(reference.height) {
            return Ok(RegistrationReport::indeterminate(
                "phase peak is outside the overlapping image domain",
                quality,
            ));
        }
        Ok(RegistrationReport {
            status: RegistrationStatus::Measured,
            shift: Some(RegistrationShift {
                dx,
                dy,
                distance: dx.hypot(dy),
            }),
            diagnostic: None,
            quality,
        })
    }
}

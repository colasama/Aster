//! Sample-rate conversion for the shared analysis and export PCM.
use crate::ProjectRenderError;
use aster_eval::AudioPcm;
use aster_video::{AudioSampleFormat, CancellationToken, FfmpegError};
use std::f64::consts::PI;

pub(crate) struct AudioResampler {
    source_rate: u64,
    target_rate: u64,
    radius: usize,
    phases: u64,
    weights: Vec<f64>,
}

impl AudioResampler {
    /// FFmpeg scales both polarities by the magnitude of the minimum integer.
    /// Map the positive endpoint to unity too, leaving floating-point PCM untouched.
    pub fn normalize(value: f32, format: AudioSampleFormat) -> f32 {
        match (format, value > 0.0) {
            (AudioSampleFormat::Unsigned8, true) => value * (128.0 / 127.0),
            (AudioSampleFormat::Signed16, true) => value * (32768.0 / 32767.0),
            _ => value,
        }
    }

    pub fn convert(
        mut pcm: AudioPcm,
        rate: u32,
        budget: usize,
        cancellation: &CancellationToken,
    ) -> Result<AudioPcm, ProjectRenderError> {
        pcm.validate(budget)?;
        if !(8_000..=192_000).contains(&rate) {
            return Err(ProjectRenderError::Invalid(
                "invalid output sample rate".into(),
            ));
        }
        if cancellation.is_cancelled() {
            return Err(FfmpegError::Cancelled.into());
        }
        if pcm.sample_rate == rate {
            return Ok(pcm);
        }

        // Keep only complete output frames. This also bounds output_index * source_rate.
        let duration = (pcm.channels[0].len() as u64)
            .checked_mul(u64::from(rate))
            .ok_or_else(|| ProjectRenderError::Invalid("PCM duration overflow".into()))?;
        let frames = duration / u64::from(pcm.sample_rate);
        let capacity = budget / (pcm.channels.len() * size_of::<f32>());
        if frames > capacity as u64 {
            return Err(ProjectRenderError::Invalid(
                "converted audio exceeds PCM budget".into(),
            ));
        }

        let filter = Self::design(pcm.sample_rate, rate, cancellation)?;
        // Replace each channel as we go so at most one additional output plane is live.
        for channel in &mut pcm.channels {
            let mut samples = Vec::new();
            samples
                .try_reserve_exact(frames as usize)
                .map_err(|_| ProjectRenderError::Invalid("cannot allocate audio channel".into()))?;
            for index in 0..frames {
                if index.is_multiple_of(256) && cancellation.is_cancelled() {
                    return Err(FfmpegError::Cancelled.into());
                }
                samples.push(filter.sample(channel, index));
            }
            *channel = samples;
        }
        pcm.sample_rate = rate;
        Ok(pcm)
    }

    fn design(
        source: u32,
        target: u32,
        cancellation: &CancellationToken,
    ) -> Result<Self, ProjectRenderError> {
        let (mut divisor, mut rest) = (source, target);
        while rest != 0 {
            (divisor, rest) = (rest, divisor % rest);
        }
        // Scale support with decimation to keep the same transition band relative
        // to the lower Nyquist frequency. The phase table stays below 410 KiB.
        let radius = (48 * source).div_ceil(target).max(48);
        let phases = (target / divisor).min(512 * 48 / radius);
        let cutoff = 0.92 * (f64::from(target) / f64::from(source)).min(1.0);
        let mut weights = Vec::with_capacity(((phases + 1) * 2 * radius) as usize);
        for phase in 0..=phases {
            if cancellation.is_cancelled() {
                return Err(FfmpegError::Cancelled.into());
            }
            let start = weights.len();
            let fraction = f64::from(phase) / f64::from(phases);
            for tap in 1..=2 * radius {
                let distance = f64::from(tap) - f64::from(radius) - fraction;
                let angle = PI * distance / f64::from(radius);
                // Four-term Blackman-Harris window centered at the exact sample time.
                let window = 0.35875
                    + 0.48829 * angle.cos()
                    + 0.14128 * (2.0 * angle).cos()
                    + 0.01168 * (3.0 * angle).cos();
                let low_pass = if distance == 0.0 {
                    cutoff
                } else {
                    (PI * cutoff * distance).sin() / (PI * distance)
                };
                weights.push(low_pass * window);
            }
            let row = &mut weights[start..];
            let dc = row.iter().sum::<f64>();
            for tap in row {
                *tap /= dc;
            }
        }
        Ok(Self {
            source_rate: u64::from(source / divisor),
            target_rate: u64::from(target / divisor),
            radius: radius as usize,
            phases: u64::from(phases),
            weights,
        })
    }

    fn position(&self, index: u64) -> (usize, usize, f64) {
        let time = index * self.source_rate;
        let phase = (time % self.target_rate) * self.phases;
        (
            (time / self.target_rate) as usize,
            (phase / self.target_rate) as usize,
            (phase % self.target_rate) as f64 / self.target_rate as f64,
        )
    }

    fn sample(&self, channel: &[f32], index: u64) -> f32 {
        let (center, row, fraction) = self.position(index);
        // Both ends of the clip are surrounded by silence. Clip the dot product
        // to the available samples, keeping the symmetric filter delay-free.
        let source = &channel[(center + 1).saturating_sub(self.radius)..];
        let skip = self.radius.saturating_sub(center + 1);
        let taps = 2 * self.radius;
        let evaluate = |phase: usize| {
            let kernel = &self.weights[phase * taps + skip..(phase + 1) * taps];
            source
                .iter()
                .zip(kernel)
                .map(|(&x, &w)| f64::from(x) * w)
                .sum::<f64>()
        };
        let value = evaluate(row);
        if fraction == 0.0 {
            return value as f32;
        }
        // Only rates with more phases than fit the table need interpolation.
        (value + fraction * (evaluate(row + 1) - value)) as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    #[test]
    fn exact_clock_and_impulse_alignment() -> Result<(), ProjectRenderError> {
        let token = CancellationToken::default();
        let filter = AudioResampler::design(44_100, 48_000, &token)?;
        let day = 86_400;
        assert_eq!(
            filter.position(day * 48_000),
            ((day * 44_100) as usize, 0, 0.0)
        );
        assert_eq!(
            filter.position(day * 48_000 - 1),
            ((day * 44_100 - 1) as usize, 13, 0.0)
        );

        let mut impulse = vec![0.0; 4_411];
        impulse[2_940] = 1.0;
        let pcm = AudioPcm {
            sample_rate: 44_100,
            channels: vec![impulse],
        };
        let output = AudioResampler::convert(pcm, 48_000, 32_768, &token)?;
        let samples = &output.channels[0];
        assert_eq!(samples.len(), 4_801);
        assert_eq!(samples.iter().position(|&x| x > 0.9), Some(3_200));
        Ok(())
    }

    #[test]
    fn band_limit_and_dc_gain_hold_at_extreme_and_coprime_rates() -> Result<(), ProjectRenderError>
    {
        let token = CancellationToken::default();
        for (source, target) in [(192_000, 8_000), (96_000, 48_000), (44_099, 48_000)] {
            let lower = f64::from(source.min(target));
            let sine = |i: u32, frequency: f64, rate: u32| {
                (TAU * frequency * f64::from(i) / f64::from(rate)).sin()
            };
            let frames = source / 16;
            let tone = |frequency| {
                (0..frames)
                    .map(|i| sine(i, frequency, source) as f32)
                    .collect()
            };
            let mut channels = vec![vec![0.75; frames as usize], tone(0.4 * lower)];
            if source > target {
                channels.push(tone(0.55 * lower));
            }
            let pcm = AudioPcm {
                sample_rate: source,
                channels,
            };
            let out = AudioResampler::convert(pcm, target, 256 * 1024, &token)?;
            // Exclude the finite clip's transients at both ends.
            for i in 64..out.channels[0].len() - 64 {
                assert_eq!(out.channels[0][i], 0.75);
                let expected = sine(i as u32, 0.4 * lower, target) as f32;
                assert!((out.channels[1][i] - expected).abs() < 1e-4);
                if source > target {
                    assert!(out.channels[2][i].abs() < 1e-4);
                }
            }
        }
        Ok(())
    }

    #[test]
    fn full_scale_budget_and_cancellation() -> Result<(), ProjectRenderError> {
        for (format, scale) in [
            (AudioSampleFormat::Unsigned8, 128.0),
            (AudioSampleFormat::Signed16, 32768.0),
        ] {
            assert_eq!(AudioResampler::normalize(1.0 - 1.0 / scale, format), 1.0);
            assert_eq!(AudioResampler::normalize(-1.0, format), -1.0);
        }
        assert_eq!(
            AudioResampler::normalize(1.2, AudioSampleFormat::Float32),
            1.2
        );
        let pcm = AudioPcm {
            sample_rate: 8_000,
            channels: vec![vec![1.0], vec![-1.0]],
        };
        let token = CancellationToken::default();
        assert!(matches!(
            AudioResampler::convert(pcm.clone(), 48_000, 47, &token),
            Err(ProjectRenderError::Invalid(_))
        ));
        let out = AudioResampler::convert(pcm.clone(), 48_000, 48, &token)?;
        assert_eq!(out.channels[0].len(), 6);
        assert_eq!(
            AudioResampler::convert(pcm.clone(), 8_000, 8, &token)?.channels,
            pcm.channels
        );
        token.cancel();
        for rate in [8_000, 48_000] {
            assert!(matches!(
                AudioResampler::convert(pcm.clone(), rate, 48, &token),
                Err(ProjectRenderError::Audio(FfmpegError::Cancelled))
            ));
        }
        Ok(())
    }
}

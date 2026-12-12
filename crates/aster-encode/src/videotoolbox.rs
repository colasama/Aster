use crate::{EncodeError, EncodedPacket, EncoderOptions, EncoderStatistics, timing::FrameClock};
use aster_macos::{Surface, VideoEncoder};
use aster_render_ir::ExportVideoConfig;
use std::sync::atomic::{AtomicBool, Ordering};

pub(crate) struct VtEncoder {
    encoder: Option<VideoEncoder>,
    video: ExportVideoConfig,
    frames: u64,
    pub statistics: EncoderStatistics,
}

impl VtEncoder {
    pub(crate) fn new(
        video: ExportVideoConfig,
        frames: u64,
        options: EncoderOptions,
    ) -> Result<Self, EncodeError> {
        let slots = options.surface_slots(&video, frames)?;
        let encoder = VideoEncoder::new(
            [video.size.width, video.size.height],
            [video.frame_rate.numerator, video.frame_rate.denominator],
            video.bitrate_bps,
            options.max_encoder_packet_bytes as usize,
            slots as usize,
        )
        .map_err(EncodeError::Platform)?;
        Ok(Self {
            encoder: Some(encoder),
            video,
            frames,
            statistics: EncoderStatistics {
                encoder_name: "VideoToolbox H.264 hardware".into(),
                ..Default::default()
            },
        })
    }

    pub(crate) fn push_surface(
        &mut self,
        frame: u64,
        surface: impl AsRef<Surface> + 'static,
        cancel: &AtomicBool,
    ) -> Result<Vec<EncodedPacket>, EncodeError> {
        if cancel.load(Ordering::Acquire) {
            self.cancel();
            return Err(EncodeError::Cancelled);
        }
        if frame != self.statistics.accepted_frames
            || frame >= self.frames
            || self.statistics.drain_completed
        {
            return Err(EncodeError::Invalid(
                "VideoToolbox frame sequence differs".into(),
            ));
        }
        let bytes = self
            .encoder
            .as_mut()
            .ok_or(EncodeError::Cancelled)?
            .push(surface, frame)
            .map_err(EncodeError::Platform)?;
        if cancel.load(Ordering::Acquire) {
            self.cancel();
            return Err(EncodeError::Cancelled);
        }
        self.statistics.accepted_frames += 1;
        self.statistics.gpu_input_frames += 1;
        let active = (self.statistics.accepted_frames - self.statistics.encoded_frames) as u32;
        self.statistics.peak_gpu_leases = self.statistics.peak_gpu_leases.max(active);
        self.statistics.peak_inflight_frames = self.statistics.peak_gpu_leases;
        self.packets(bytes)
    }

    fn packets(&mut self, batch: Vec<Vec<u8>>) -> Result<Vec<EncodedPacket>, EncodeError> {
        let mut packets = Vec::with_capacity(batch.len());
        for bytes in batch {
            let mut metadata =
                FrameClock::at(self.video.frame_rate, self.statistics.encoded_frames)?;
            metadata.payload_bytes = u32::try_from(bytes.len())
                .map_err(|_| EncodeError::Invalid("packet too large".into()))?;
            self.statistics.encoded_frames += 1;
            self.statistics.encoded_bytes += bytes.len() as u64;
            self.statistics.retired_gpu_frames += 1;
            packets.push(EncodedPacket { metadata, bytes });
        }
        Ok(packets)
    }

    pub(crate) fn finish(
        &mut self,
        cancel: &AtomicBool,
    ) -> Result<Vec<EncodedPacket>, EncodeError> {
        if cancel.load(Ordering::Acquire) {
            self.cancel();
            return Err(EncodeError::Cancelled);
        }
        if self.statistics.drain_completed || self.statistics.accepted_frames != self.frames {
            return Err(EncodeError::Invalid(
                "VideoToolbox drain is incomplete".into(),
            ));
        }
        let bytes = self
            .encoder
            .take()
            .ok_or(EncodeError::Cancelled)?
            .finish()
            .map_err(EncodeError::Platform)?;
        if cancel.load(Ordering::Acquire) {
            self.cancel();
            return Err(EncodeError::Cancelled);
        }
        let packets = self.packets(bytes)?;
        if self.statistics.encoded_frames != self.frames {
            return Err(EncodeError::Invalid("missing VideoToolbox output".into()));
        }
        self.statistics.drain_completed = true;
        Ok(packets)
    }

    pub(crate) fn cancel(&mut self) {
        self.statistics.cancelled = true;
        self.encoder.take();
    }
}

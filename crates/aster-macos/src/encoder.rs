use crate::{Surface, encoder_output::EncoderOutput};
use objc2_core_foundation::{CFBoolean, CFDictionary, CFNumber, CFRetained, CFType};
use objc2_core_media::{CMTime, kCMVideoCodecType_H264};
use objc2_core_video::*;
use objc2_video_toolbox::*;
use std::{
    collections::VecDeque,
    ffi::c_void,
    ptr::{self, NonNull},
    sync::Mutex,
};

struct PendingFrame {
    time: CMTime,
    slot: usize,
    // The renderer may recycle a surface only after its encoder callback completes.
    _lease: Box<dyn AsRef<Surface>>,
}

/// A bounded FIFO associates each asynchronous callback with its submitted source frame.
pub struct VideoEncoder {
    session: CFRetained<VTCompressionSession>,
    pending: VecDeque<PendingFrame>,
    outputs: Vec<Mutex<EncoderOutput>>,
    next_slot: usize,
    size: [u32; 2],
    rate: [u32; 2],
}

impl VideoEncoder {
    pub fn new(
        size: [u32; 2],
        rate: [u32; 2],
        bitrate: u32,
        maximum: usize,
        slots: usize,
    ) -> Result<Self, String> {
        Surface::allocation_bytes(size[0], size[1])?;
        if rate[0] == 0
            || rate[0] > i32::MAX as u32
            || rate[1] == 0
            || bitrate == 0
            || !(1..=3).contains(&slots)
            || maximum == 0
            || maximum > 67_108_864
        {
            return Err("invalid VideoToolbox limits".into());
        }
        unsafe {
            let spec = CFDictionary::from_slices(
                &[kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder],
                &[CFBoolean::new(true)],
            );
            let pixel_format = CFNumber::new_i64(kCVPixelFormatType_32BGRA as i64);
            let width = CFNumber::new_i64(size[0] as i64);
            let height = CFNumber::new_i64(size[1] as i64);
            let empty = CFDictionary::<CFType, CFType>::empty();
            let attributes = CFDictionary::from_slices(
                &[
                    kCVPixelBufferPixelFormatTypeKey,
                    kCVPixelBufferWidthKey,
                    kCVPixelBufferHeightKey,
                    kCVPixelBufferIOSurfacePropertiesKey,
                ],
                &[
                    pixel_format.as_ref(),
                    width.as_ref(),
                    height.as_ref(),
                    empty.as_ref(),
                ] as &[&CFType],
            );
            let mut raw = ptr::null_mut();
            Self::check(
                VTCompressionSession::create(
                    None,
                    size[0] as i32,
                    size[1] as i32,
                    kCMVideoCodecType_H264,
                    Some(spec.as_opaque()),
                    Some(attributes.as_opaque()),
                    None,
                    Some(EncoderOutput::callback),
                    ptr::null_mut(),
                    NonNull::from(&mut raw),
                ),
                "create hardware encoder",
            )?;
            let session =
                CFRetained::from_raw(NonNull::new(raw).ok_or("missing VideoToolbox session")?);
            let encoder = Self {
                session,
                pending: VecDeque::with_capacity(slots),
                outputs: (0..slots)
                    .map(|_| {
                        Mutex::new(EncoderOutput {
                            maximum,
                            packet: Ok(None),
                        })
                    })
                    .collect(),
                next_slot: 0,
                size,
                rate,
            };
            let bitrate = CFNumber::new_i64(bitrate as i64);
            let fps = CFNumber::new_f64(f64::from(rate[0]) / f64::from(rate[1]));
            let properties = CFDictionary::from_slices(
                &[
                    kVTCompressionPropertyKey_AverageBitRate,
                    kVTCompressionPropertyKey_ExpectedFrameRate,
                    kVTCompressionPropertyKey_AllowFrameReordering,
                    kVTCompressionPropertyKey_RealTime,
                    kVTCompressionPropertyKey_ProfileLevel,
                    kVTCompressionPropertyKey_ColorPrimaries,
                    kVTCompressionPropertyKey_TransferFunction,
                    kVTCompressionPropertyKey_YCbCrMatrix,
                ],
                &[
                    bitrate.as_ref(),
                    fps.as_ref(),
                    CFBoolean::new(false).as_ref(),
                    CFBoolean::new(false).as_ref(),
                    kVTProfileLevel_H264_High_AutoLevel.as_ref(),
                    kCVImageBufferColorPrimaries_ITU_R_709_2.as_ref(),
                    kCVImageBufferTransferFunction_ITU_R_709_2.as_ref(),
                    kCVImageBufferYCbCrMatrix_ITU_R_709_2.as_ref(),
                ] as &[&CFType],
            );
            Self::check(
                VTSessionSetProperties(encoder.session.as_ref(), properties.as_opaque()),
                "configure encoder",
            )?;
            Self::check(
                encoder.session.prepare_to_encode_frames(),
                "prepare encoder",
            )?;
            let mut hardware: *mut CFType = ptr::null_mut();
            Self::check(
                VTSessionCopyProperty(
                    encoder.session.as_ref(),
                    kVTCompressionPropertyKey_UsingHardwareAcceleratedVideoEncoder,
                    None,
                    (&mut hardware as *mut *mut CFType).cast::<c_void>(),
                ),
                "verify hardware encoder",
            )?;
            let hardware = CFRetained::from_raw(
                NonNull::new(hardware).ok_or("missing hardware encoder property")?,
            );
            if hardware
                .downcast_ref::<CFBoolean>()
                .is_none_or(|value| !value.as_bool())
            {
                return Err("VideoToolbox hardware encoder is unavailable".into());
            }
            Ok(encoder)
        }
    }

    pub fn push(
        &mut self,
        lease: impl AsRef<Surface> + 'static,
        frame: u64,
    ) -> Result<Vec<Vec<u8>>, String> {
        if self.pending.len() >= self.outputs.len() {
            return Err("VideoToolbox input queue is full".into());
        }
        let surface = lease.as_ref();
        if [surface.width, surface.height] != self.size
            || frame > i64::MAX as u64 / u64::from(self.rate[1])
        {
            return Err("VideoToolbox input extent or clock differs".into());
        }
        // Slot addresses are fixed for the session lifetime. Retire in FIFO order so
        // a slot is never reused while its callback can still write to it.
        let slot = self.next_slot;
        let context = ptr::from_ref(&self.outputs[slot]).cast_mut().cast();
        unsafe {
            let mut pixel = ptr::null_mut();
            Self::check(
                CVPixelBufferCreateWithIOSurface(
                    None,
                    &surface.raw,
                    None,
                    NonNull::from(&mut pixel),
                ),
                "wrap IOSurface",
            )?;
            let pixel = CFRetained::from_raw(
                NonNull::new(pixel).ok_or("missing VideoToolbox pixel buffer")?,
            );
            let time = CMTime::new(
                (frame * u64::from(self.rate[1])) as i64,
                self.rate[0] as i32,
            );
            let duration = CMTime::new(i64::from(self.rate[1]), self.rate[0] as i32);
            // Register before submission because VideoToolbox can call back synchronously.
            self.pending.push_back(PendingFrame {
                time,
                slot,
                _lease: Box::new(lease),
            });
            self.next_slot = (slot + 1) % self.outputs.len();
            Self::check(
                self.session
                    .encode_frame(&pixel, time, duration, None, context, ptr::null_mut()),
                "encode frame",
            )?;
        }
        self.collect(false)
    }

    pub fn finish(&mut self) -> Result<Vec<Vec<u8>>, String> {
        if let Some(last) = self.pending.back() {
            Self::check(
                unsafe { self.session.complete_frames(last.time) },
                "drain encoder",
            )?;
        }
        self.collect(true)
    }

    fn collect(&mut self, draining: bool) -> Result<Vec<Vec<u8>>, String> {
        let mut packets = Vec::new();
        while let Some(front) = self.pending.front() {
            let mut output = self.outputs[front.slot]
                .lock()
                .map_err(|_| "poisoned encoder output")?;
            if !draining && matches!(output.packet, Ok(None)) {
                if self.pending.len() < self.outputs.len() {
                    break;
                }
                // Only the oldest frame must finish before a surface can be reused.
                drop(output);
                Self::check(
                    unsafe { self.session.complete_frames(front.time) },
                    "wait for surface",
                )?;
                output = self.outputs[front.slot]
                    .lock()
                    .map_err(|_| "poisoned encoder output")?;
            }
            let bytes = std::mem::replace(&mut output.packet, Ok(None))?
                .ok_or("VideoToolbox produced no packet")?;
            drop(output);
            self.pending.pop_front();
            packets.push(bytes);
        }
        Ok(packets)
    }

    pub(crate) fn check(status: i32, operation: &str) -> Result<(), String> {
        if status != 0 {
            return Err(format!("VideoToolbox {operation} failed: {status}"));
        }
        Ok(())
    }
}

impl Drop for VideoEncoder {
    fn drop(&mut self) {
        // Invalidate synchronously stops callbacks before pending slots are dropped.
        unsafe {
            self.session.invalidate();
        }
    }
}

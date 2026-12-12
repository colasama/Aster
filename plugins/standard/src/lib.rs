mod catalog;
mod color;
mod compositing;
mod generate;
mod program;
mod shader;
mod spatial;
mod stylize;

use aster_effect_api::Frame;
pub use program::Opcode;

pub struct Effects;

impl Effects {
    fn pack<const N: usize>(values: [f64; N]) -> [f64; 16] {
        const {
            assert!(N <= 16);
        }
        let mut operation = [0.0; 16];
        operation[..N].copy_from_slice(&values);
        operation
    }

    fn color(frame: &dyn Frame, value: f64) -> [f64; 3] {
        let rgb = frame.round(value).clamp(0.0, 16_777_215.0) as u32;
        [16, 8, 0].map(|shift| f64::from((rgb >> shift) & 255) / 255.0)
    }
}

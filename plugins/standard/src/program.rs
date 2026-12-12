pub struct Opcode;

impl Opcode {
    /// Keep time for every shared opcode that reads or changes the local effect clock.
    /// Unknown revisions remain conservative until the shader-consumer audit is updated.
    pub fn depends_on_time(code: f32) -> bool {
        if !Self::valid(code) {
            return true;
        }
        matches!(
            code as u32,
            7 | 10
                | 16
                | 25
                | 26
                | 30
                | 36
                | 40
                | 62
                | 68
                | 69
                | 75
                | 78
                | 79
                | 80
                | 84
                | 85
                | 86
                | 87
                | 88
                | 104
                | 105
                | 140
                | 143
                | 145
                | 147
                | 156
                | 157
                | 158
                | 159
                | 160
                | 162
                | 163
                | 182
                | 184
                | 185
                | 187
                | 200
                | 215
                | 221
                | 246
                | 250
                | 251
                | 252
                | 253
                | 255
                | 256
        )
    }

    pub const GLOW: f32 = 102.0;
    pub const LUT: f32 = 32.0;
    pub const MASK_BEGIN: f64 = 106.0;
    pub const MASK_END: f64 = 107.0;

    pub fn valid(code: f32) -> bool {
        (1.0..=268.0).contains(&code) && code.fract() == 0.0
    }

    pub fn uses_blur(code: f32) -> bool {
        matches!(
            code as u32,
            17 | 101 | 104 | 105 | 116 | 118 | 121 | 123 | 141 | 146 | 171 | 219 | 221
                ..=226 | 240 | 248 | 268
        )
    }

    /// Only specialize cases verified against the full shader.
    pub fn specializable(code: f32) -> bool {
        matches!(
            code,
            12.0 | 17.0 | 18.0 | 27.0 | 50.0 | 62.0 | 82.0 | 102.0 | 104.0 | 105.0 | 183.0
        )
    }

    pub fn radii(lanes: &[f32; 16]) -> (f32, f32) {
        let mut glow_radius = 0.0_f32;
        let radius = match lanes[0] as u32 {
            17 | 248 => lanes[2],
            101 => lanes[1] * if lanes[2] > 0.5 { 0.72 } else { 1.0 },
            102 => {
                glow_radius = glow_radius.max(lanes[2]);
                // Preserve the unmasked shader branch if the supplied glow flag is absent.
                lanes[2]
            }
            104 => (lanes[14] * 18.0).max(0.5),
            105 => (lanes[4] * 28.0).max(0.5),
            116 => lanes[1].max(lanes[2]).max(lanes[3]),
            118 | 121 | 123 | 141 | 146 | 171 | 221..=226 | 240 => lanes[1],
            219 => (lanes[1] * 0.5).max(0.5),
            // Bokeh's absolute CoC is bounded by radius * abs(sign). Its 0.3 LOD
            // scale is smaller than the common 1/3 scale used below.
            268 => lanes[1].max(0.0) * lanes[3].abs(),
            _ => 0.0,
        };
        (radius, glow_radius)
    }

    pub fn padding(op: &[f32; 16]) -> Option<f64> {
        let mut padding = 0.0;
        match op[0] {
            2.0 if (2.0..=65536.0).contains(&op[1]) => {}
            3.0 if op[1..8].iter().all(|value| (0.0..=1.0).contains(value)) => {}
            4.0 if op[1..5].iter().all(|value| (0.0..=1.0).contains(value)) => {}
            32.0 if (0.0..=1.0).contains(&op[1])
                && op[2..9].iter().all(|value| value.abs() <= 65504.0) => {}
            132.0
                if op[1..5].iter().all(|value| (0.0..=1.0).contains(value))
                    && (0.0..=1_000_000.0).contains(&op[5])
                    && (0.0..=1.0).contains(&op[6])
                    && (0.05..=64.0).contains(&op[7]) =>
            {
                padding += f64::from(op[5]);
            }
            134.0
                if op[1..5].iter().all(|value| (0.0..=1.0).contains(value))
                    && op[5].abs() <= 1_000_000.0
                    && (0.0..=2.0).contains(&op[6]) =>
            {
                padding += f64::from(op[5].abs());
            }
            _ => return None,
        }

        Some(padding)
    }
}

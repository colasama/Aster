use crate::Effects;
use aster_effect_api::Frame;

impl Effects {
    pub(crate) fn box_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([57.0, frame.value("radius", 12.0)])
    }

    pub(crate) fn camera_lens_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            58.0,
            frame.value("radius", 18.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("highlightThreshold", 0.72),
            frame.value("highlightGain", 1.25),
        ])
    }

    pub(crate) fn change_to_color(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("fromColor", 4023807.0));
        let vector_1 = Self::color(frame, frame.value("toColor", 16732071.0));
        Self::pack([
            59.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("tolerance", 0.22),
            frame.value("softness", 0.12),
            vector_1[0],
            vector_1[1],
            vector_1[2],
            frame.value("preserveLuminance", 1.0),
        ])
    }

    pub(crate) fn leave_color(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16726898.0));
        Self::pack([
            60.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("tolerance", 0.24),
            frame.value("softness", 0.16),
            (frame.value("amount", 100.0) / 100.0),
        ])
    }

    pub(crate) fn extract(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            61.0,
            frame.value("blackPoint", 0.12),
            frame.value("whitePoint", 0.88),
            frame.value("softness", 0.04),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn roughen_edges(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            62.0,
            frame.value("border", 12.0),
            frame.value("scale", 80.0),
            frame.value("complexity", 3.0),
            frame.value("evolution", 0.0),
            frame.value("sharpness", 0.15),
        ])
    }

    pub(crate) fn light_burst(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 10345727.0));
        Self::pack([
            63.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("rayLength", 160.0),
            frame.value("intensity", 1.4),
            (frame.value("blend", 100.0) / 100.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn radial_shadow(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 528415.0));
        Self::pack([
            64.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 35.0) / 100.0),
            frame.value("distance", 48.0),
            (frame.value("opacity", 55.0) / 100.0),
            frame.value("softness", 18.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn brightness_contrast(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            97.0,
            frame.value("brightness", 0.0),
            frame.value("contrast", 1.0),
        ])
    }

    pub(crate) fn exposure(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            98.0,
            frame.value("exposure", 0.0),
            frame.value("offset", 0.0),
            frame.value("gamma", 1.0),
        ])
    }

    pub(crate) fn hue_saturation(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            31.0,
            ((frame.value("hue", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("saturation", 1.0),
            frame.value("lightness", 0.0),
        ])
    }

    pub(crate) fn levels(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            27.0,
            frame.value("inputBlack", 0.0),
            frame.value("inputWhite", 1.0),
            frame.value("gamma", 1.0),
            frame.value("outputBlack", 0.0),
            frame.value("outputWhite", 1.0),
        ])
    }

    pub(crate) fn curves(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            28.0,
            frame.value("shadows", 0.0),
            frame.value("midtones", 0.0),
            frame.value("highlights", 0.0),
            frame.value("redShadows", 0.0),
            frame.value("greenShadows", 0.0),
            frame.value("blueShadows", 0.0),
            frame.value("redMidtones", 0.0),
            frame.value("greenMidtones", 0.0),
            frame.value("blueMidtones", 0.0),
            frame.value("redHighlights", 0.0),
            frame.value("greenHighlights", 0.0),
            frame.value("blueHighlights", 0.0),
        ])
    }

    pub(crate) fn vibrance(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            100.0,
            frame.value("vibrance", 0.0),
            frame.value("saturation", 1.0),
        ])
    }

    pub(crate) fn tint(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("black", 1385542.0));
        let vector_1 = Self::color(frame, frame.value("white", 14477567.0));
        Self::pack([
            3.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("amount", 100.0) / 100.0),
            vector_1[0],
            vector_1[1],
            vector_1[2],
        ])
    }

    pub(crate) fn color_balance(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            23.0,
            frame.value("shadows", 0.0),
            frame.value("midtones", 0.0),
            frame.value("highlights", 0.0),
            frame.value("preserveLuminosity", 1.0),
        ])
    }

    pub(crate) fn color_matrix(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            99.0,
            frame.value("contrast", 1.0),
            frame.value("saturation", 1.0),
            frame.value("gain", 1.0),
            frame.value("matrix00", 1.0),
            frame.value("matrix01", 0.0),
            frame.value("matrix02", 0.0),
            frame.value("offset0", 0.0),
            frame.value("matrix10", 0.0),
            frame.value("matrix11", 1.0),
            frame.value("matrix12", 0.0),
            frame.value("offset1", 0.0),
            frame.value("matrix20", 0.0),
            frame.value("matrix21", 0.0),
            frame.value("matrix22", 1.0),
            frame.value("offset2", 0.0),
        ])
    }

    pub(crate) fn channel_mixer(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            4.0,
            frame.value("red", 1.0),
            frame.value("green", 1.0),
            frame.value("blue", 1.0),
            frame.value("monochrome", 0.0),
            frame.value("greenToRed", 0.0),
            frame.value("blueToRed", 0.0),
            frame.value("redToGreen", 0.0),
            frame.value("blueToGreen", 0.0),
            frame.value("redToBlue", 0.0),
            frame.value("greenToBlue", 0.0),
        ])
    }

    pub(crate) fn minimax(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            29.0,
            frame.value("radius", 2.0),
            frame.value("operation", 0.0),
            frame.value("channel", 0.0),
        ])
    }

    pub(crate) fn printer_lights(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            227.0,
            frame.value("red", 0.0),
            frame.value("green", 0.0),
            frame.value("blue", 0.0),
            frame.value("master", 0.0),
            frame.value("pointSize", 0.025),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn hue_vs_hue(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            228.0,
            ((frame.value("center", 0.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("range", 35.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("shift", 18.0) * std::f64::consts::PI) / 180.0),
            frame.value("softness", 0.12),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn hue_vs_saturation(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            229.0,
            ((frame.value("center", 0.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("range", 35.0) * std::f64::consts::PI) / 180.0),
            frame.value("saturation", 1.2),
            frame.value("softness", 0.12),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn luma_vs_saturation(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            230.0,
            frame.value("shadows", 0.75),
            frame.value("midtones", 1.0),
            frame.value("highlights", 0.85),
            frame.value("shadowEnd", 0.28),
            frame.value("highlightStart", 0.68),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn shadow_desaturate(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            231.0,
            frame.value("threshold", 0.22),
            frame.value("softness", 0.14),
            frame.value("saturation", 0.35),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn highlight_tint(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16761468.0));
        Self::pack([
            232.0,
            frame.value("threshold", 0.72),
            frame.value("softness", 0.18),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("amount", 28.0) / 100.0),
            frame.value("preserveLuminance", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn filmic_tone_map(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            233.0,
            frame.value("curve", 0.0),
            frame.value("exposure", 0.0),
            frame.value("whitePoint", 4.0),
            frame.value("toe", 0.08),
            frame.value("shoulder", 0.18),
            frame.value("saturation", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn skin_tone_refine(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            234.0,
            ((frame.value("center", 32.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("range", 28.0) * std::f64::consts::PI) / 180.0),
            frame.value("softness", 0.16),
            frame.value("saturation", 1.04),
            frame.value("lightness", 0.015),
            frame.value("warmth", 0.035),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn asc_cdl(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            188.0,
            frame.value("slopeR", 1.0),
            frame.value("slopeG", 1.0),
            frame.value("slopeB", 1.0),
            frame.value("offsetR", 0.0),
            frame.value("offsetG", 0.0),
            frame.value("offsetB", 0.0),
            frame.value("powerR", 1.0),
            frame.value("powerG", 1.0),
            frame.value("powerB", 1.0),
            frame.value("saturation", 1.0),
        ])
    }

    pub(crate) fn rgb_lift_gamma_gain(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            189.0,
            frame.value("liftR", 0.0),
            frame.value("liftG", 0.0),
            frame.value("liftB", 0.0),
            frame.value("gammaR", 1.0),
            frame.value("gammaG", 1.0),
            frame.value("gammaB", 1.0),
            frame.value("gainR", 1.0),
            frame.value("gainG", 1.0),
            frame.value("gainB", 1.0),
            frame.value("master", 1.0),
        ])
    }

    pub(crate) fn log_wheels(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            190.0,
            ((frame.value("shadowHue", 220.0) * std::f64::consts::PI) / 180.0),
            frame.value("shadowAmount", 0.0),
            ((frame.value("midtoneHue", 30.0) * std::f64::consts::PI) / 180.0),
            frame.value("midtoneAmount", 0.0),
            ((frame.value("highlightHue", 45.0) * std::f64::consts::PI) / 180.0),
            frame.value("highlightAmount", 0.0),
            frame.value("shadowRange", 0.32),
            frame.value("highlightRange", 0.68),
            frame.value("saturation", 1.0),
        ])
    }

    pub(crate) fn hsl_secondary(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            191.0,
            ((frame.value("hueCenter", 210.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("hueRange", 35.0) * std::f64::consts::PI) / 180.0),
            frame.value("saturationMin", 0.15),
            frame.value("saturationMax", 1.0),
            frame.value("luminanceMin", 0.0),
            frame.value("luminanceMax", 1.0),
            frame.value("softness", 0.1),
            ((frame.value("hueShift", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("saturation", 1.0),
            frame.value("lightness", 0.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn highlight_recovery(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            192.0,
            frame.value("threshold", 0.82),
            (frame.value("strength", 75.0) / 100.0),
            frame.value("rolloff", 2.5),
            (frame.value("saturation", 65.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn gamut_compressor(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            193.0,
            frame.value("threshold", 0.72),
            frame.value("limit", 1.0),
            frame.value("power", 2.0),
            frame.value("preserveLuminance", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn false_color(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            194.0,
            frame.value("mode", 0.0),
            frame.value("middleGray", 0.18),
            frame.value("range", 6.0),
            (frame.value("opacity", 100.0) / 100.0),
        ])
    }

    pub(crate) fn film_print_density(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            195.0,
            frame.value("cyan", 0.0),
            frame.value("magenta", 0.0),
            frame.value("yellow", 0.0),
            frame.value("density", 0.0),
            frame.value("contrast", 1.08),
            frame.value("softClip", 0.85),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn photo_filter(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16753485.0));
        Self::pack([
            89.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("density", 25.0) / 100.0),
            frame.value("preserveLuminance", 1.0),
            frame.value("exposure", 0.0),
        ])
    }

    pub(crate) fn selective_color(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            90.0,
            frame.value("target", 0.0),
            (frame.value("cyan", 0.0) / 100.0),
            (frame.value("magenta", 0.0) / 100.0),
            (frame.value("yellow", 0.0) / 100.0),
            (frame.value("black", 0.0) / 100.0),
            frame.value("relative", 1.0),
        ])
    }

    pub(crate) fn shadows_highlights(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            91.0,
            (frame.value("shadows", 30.0) / 100.0),
            (frame.value("highlights", 20.0) / 100.0),
            (frame.value("shadowWidth", 50.0) / 100.0),
            (frame.value("highlightWidth", 50.0) / 100.0),
            (frame.value("colorCorrection", 20.0) / 100.0),
            frame.value("midtoneContrast", 0.0),
        ])
    }

    pub(crate) fn gamma_pedestal_gain(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            92.0,
            frame.value("gamma", 1.0),
            frame.value("pedestal", 0.0),
            frame.value("gain", 1.0),
            frame.value("redGain", 1.0),
            frame.value("greenGain", 1.0),
            frame.value("blueGain", 1.0),
        ])
    }

    pub(crate) fn hdr_compander(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            93.0,
            frame.value("mode", 0.0),
            frame.value("threshold", 0.7),
            frame.value("ratio", 4.0),
            frame.value("exposure", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn broadcast_colors(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            94.0,
            frame.value("standard", 0.0),
            frame.value("maximumSignal", 1.0),
            frame.value("method", 0.0),
            frame.value("softness", 0.08),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn white_balance(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            95.0,
            frame.value("temperature", 0.0),
            frame.value("tint", 0.0),
            (frame.value("adaptation", 100.0) / 100.0),
            frame.value("preserveLuminance", 1.0),
        ])
    }

    pub(crate) fn color_emboss(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            96.0,
            ((frame.value("direction", 135.0) * std::f64::consts::PI) / 180.0),
            frame.value("relief", 2.0),
            frame.value("contrast", 1.5),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn fill(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 5079295.0));
        Self::pack([
            37.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
        ])
    }

    pub(crate) fn invert(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            38.0,
            frame.value("channel", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn threshold(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            39.0,
            frame.value("level", 0.5),
            frame.value("smoothness", 0.02),
        ])
    }

    pub(crate) fn looks_color_lab(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            104.0,
            frame.value("temperature", 0.0),
            frame.value("tint", 0.0),
            frame.value("exposure", 0.0),
            frame.value("contrast", 1.08),
            frame.value("pivot", 0.42),
            frame.value("saturation", 1.0),
            frame.value("vibrance", 0.15),
            frame.value("lift", 0.0),
            frame.value("gamma", 1.0),
            frame.value("gain", 1.0),
            frame.value("fade", 0.0),
            frame.value("vignette", 0.22),
            frame.value("grain", 0.04),
            frame.value("bloom", 0.35),
        ])
    }

    pub(crate) fn film_emulation(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            105.0,
            frame.value("stock", 0.0),
            frame.value("strength", 1.0),
            frame.value("grain", 0.08),
            frame.value("halation", 0.18),
            frame.value("weave", 0.0),
        ])
    }

    pub(crate) fn split_tone(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            12.0,
            ((frame.value("shadowHue", 220.0) * std::f64::consts::PI) / 180.0),
            frame.value("shadowAmount", 0.12),
            ((frame.value("highlightHue", 38.0) * std::f64::consts::PI) / 180.0),
            frame.value("highlightAmount", 0.1),
            frame.value("balance", 0.0),
        ])
    }

    pub(crate) fn lut(frame: &dyn Frame) -> [f64; 16] {
        let (vector_0, vector_1) = frame.lut_domain();
        Self::pack([
            32.0,
            (frame.value("intensity", 100.0) / 100.0),
            frame.value("interpolation", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
        ])
    }
}

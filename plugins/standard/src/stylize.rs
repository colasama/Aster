use crate::Effects;
use aster_effect_api::Frame;

impl Effects {
    pub(crate) fn glow(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            102.0,
            frame.value("threshold", 0.65),
            frame.value("radius", 42.0),
            frame.value("intensity", 1.1),
            frame.value("composite", 0.0),
        ])
    }

    pub(crate) fn bloom(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            102.0,
            frame.value("threshold", 0.8),
            frame.value("radius", 96.0),
            frame.value("intensity", 0.8),
            0.0,
            frame.value("anamorphic", 0.0),
        ])
    }

    pub(crate) fn find_edges(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            8.0,
            frame.value("invert", 0.0),
            (frame.value("blend", 0.0) / 100.0),
        ])
    }

    pub(crate) fn mosaic(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            1.0,
            frame.value("blocksX", 64.0),
            frame.value("blocksY", 36.0),
            frame.value("sharp", 1.0),
        ])
    }

    pub(crate) fn posterize(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([2.0, frame.value("levels", 8.0)])
    }

    pub(crate) fn emboss(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            9.0,
            ((frame.value("direction", 135.0) * std::f64::consts::PI) / 180.0),
            frame.value("relief", 2.0),
            frame.value("contrast", 1.0),
            (frame.value("blend", 0.0) / 100.0),
        ])
    }

    pub(crate) fn add_grain(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            140.0,
            (frame.value("intensity", 18.0) / 100.0),
            frame.value("size", 1.4),
            frame.value("softness", 0.35),
            (frame.value("colorAmount", 20.0) / 100.0),
            (frame.value("shadows", 100.0) / 100.0),
            (frame.value("midtones", 75.0) / 100.0),
            (frame.value("highlights", 45.0) / 100.0),
            frame.value("speed", 1.0),
        ])
    }

    pub(crate) fn dust_scratches(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            141.0,
            frame.value("radius", 3.0),
            frame.value("threshold", 0.12),
            frame.value("softness", 0.04),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn median(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            142.0,
            frame.value("radius", 2.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn noise_alpha(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            143.0,
            (frame.value("amount", 12.0) / 100.0),
            frame.value("mode", 0.0),
            frame.value("size", 1.0),
            frame.value("speed", 1.0),
            frame.value("clip", 1.0),
        ])
    }

    pub(crate) fn noise_hls(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            144.0,
            ((frame.value("hue", 8.0) * std::f64::consts::PI) / 180.0),
            (frame.value("lightness", 8.0) / 100.0),
            (frame.value("saturation", 12.0) / 100.0),
            frame.value("size", 1.0),
            frame.value("phase", 0.0),
        ])
    }

    pub(crate) fn noise_hls_auto(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            145.0,
            (frame.value("amount", 12.0) / 100.0),
            (frame.value("colorAmount", 35.0) / 100.0),
            frame.value("size", 1.0),
            frame.value("speed", 2.0),
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn remove_grain(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            146.0,
            frame.value("radius", 2.5),
            frame.value("threshold", 0.1),
            frame.value("softness", 0.08),
            (frame.value("strength", 75.0) / 100.0),
        ])
    }

    pub(crate) fn turbulent_noise(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            147.0,
            frame.value("type", 0.0),
            frame.value("contrast", 1.4),
            frame.value("brightness", 0.0),
            frame.value("scale", 180.0),
            frame.value("evolution", 0.0),
            (frame.value("opacity", 65.0) / 100.0),
            frame.value("blendMode", 0.0),
        ])
    }

    pub(crate) fn noise(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            40.0,
            (frame.value("amount", 12.0) / 100.0),
            frame.value("colorNoise", 1.0),
        ])
    }

    pub(crate) fn mirror(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            41.0,
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("center", 50.0) / 100.0),
        ])
    }

    pub(crate) fn motion_tile(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            42.0,
            (frame.value("outputWidth", 200.0) / 100.0),
            (frame.value("outputHeight", 200.0) / 100.0),
            frame.value("mirrorEdges", 1.0),
        ])
    }

    pub(crate) fn venetian_blinds(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            43.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("direction", 90.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 80.0),
            frame.value("feather", 4.0),
        ])
    }

    pub(crate) fn gradient_ramp(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("startColor", 1517928.0));
        let vector_1 = Self::color(frame, frame.value("endColor", 9270511.0));
        Self::pack([
            44.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            ((frame.value("angle", 90.0) * std::f64::consts::PI) / 180.0),
            vector_1[0],
            vector_1[1],
            vector_1[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn drop_shadow(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 0.0));
        Self::pack([
            45.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 60.0) / 100.0),
            ((frame.value("direction", 135.0) * std::f64::consts::PI) / 180.0),
            frame.value("distance", 24.0),
            frame.value("softness", 18.0),
            (frame.value("spread", 0.0) / 100.0),
        ])
    }

    pub(crate) fn tritone(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("shadows", 1385542.0));
        let vector_1 = Self::color(frame, frame.value("midtones", 7173288.0));
        let vector_2 = Self::color(frame, frame.value("highlights", 14477567.0));
        Self::pack([
            46.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
            vector_2[0],
            vector_2[1],
            vector_2[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn lens_distortion(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            47.0,
            frame.value("curvature", 0.18),
            (frame.value("zoom", 100.0) / 100.0),
        ])
    }

    pub(crate) fn black_white(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("tintColor", 12110056.0));
        Self::pack([
            48.0,
            frame.value("reds", 0.3),
            frame.value("greens", 0.59),
            frame.value("blues", 0.11),
            frame.value("tint", 1.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn colorama(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            49.0,
            ((frame.value("phase", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("palette", 0.0),
            frame.value("saturation", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn light_sweep(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16777215.0));
        Self::pack([
            50.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            ((frame.value("direction", 45.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 120.0),
            frame.value("intensity", 2.0),
            frame.value("edgeThickness", 1.5),
            (frame.value("blend", 100.0) / 100.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn kaleidoscope(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            51.0,
            frame.value("segments", 8.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            (frame.value("zoom", 100.0) / 100.0),
        ])
    }

    pub(crate) fn bevel_alpha(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("highlightColor", 16777215.0));
        let vector_1 = Self::color(frame, frame.value("shadowColor", 1053992.0));
        Self::pack([
            52.0,
            ((frame.value("direction", 135.0) * std::f64::consts::PI) / 180.0),
            frame.value("relief", 4.0),
            frame.value("intensity", 1.0),
            (frame.value("blend", 100.0) / 100.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
        ])
    }

    pub(crate) fn glass(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            53.0,
            frame.value("softness", 2.0),
            frame.value("height", 6.0),
            frame.value("displacement", 12.0),
            ((frame.value("lightDirection", 315.0) * std::f64::consts::PI) / 180.0),
            frame.value("lightHeight", 1.5),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn cartoon(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            54.0,
            frame.value("edgeThreshold", 0.16),
            frame.value("levels", 6.0),
            frame.value("edgeSoftness", 0.04),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn solarize(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            55.0,
            frame.value("threshold", 0.5),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn simple_choker(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            56.0,
            frame.value("choke", 2.0),
            frame.value("softness", 1.0),
        ])
    }

    pub(crate) fn zebra_overlay(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16766250.0));
        Self::pack([
            259.0,
            frame.value("threshold", 0.82),
            frame.value("spacing", 16.0),
            ((frame.value("angle", 45.0) * std::f64::consts::PI) / 180.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 75.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn gamut_warning(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16711935.0));
        Self::pack([
            260.0,
            frame.value("gamut", 0.0),
            frame.value("limit", 1.0),
            frame.value("chromaLimit", 0.82),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 80.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn focus_peaking(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 58879.0));
        Self::pack([
            261.0,
            frame.value("radius", 1.5),
            frame.value("threshold", 0.08),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 90.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn alpha_boundary(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 3800968.0));
        Self::pack([
            262.0,
            frame.value("radius", 2.0),
            frame.value("threshold", 0.05),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 90.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn scanlines(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            251.0,
            frame.value("spacing", 4.0),
            frame.value("width", 1.0),
            (frame.value("intensity", 38.0) / 100.0),
            frame.value("phase", 0.0),
            frame.value("speed", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn tape_dropout(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            252.0,
            (frame.value("density", 18.0) / 100.0),
            frame.value("length", 420.0),
            frame.value("height", 3.0),
            frame.value("speed", 14.0),
            frame.value("seed", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn head_switching(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            253.0,
            (frame.value("height", 12.0) / 100.0),
            frame.value("amount", 72.0),
            frame.value("speed", 0.45),
            (frame.value("softness", 24.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn compression_blocks(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            254.0,
            frame.value("blockSize", 16.0),
            (frame.value("quality", 42.0) / 100.0),
            (frame.value("chromaLoss", 55.0) / 100.0),
            (frame.value("ringing", 18.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn film_damage(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            256.0,
            (frame.value("scratches", 24.0) / 100.0),
            (frame.value("dust", 18.0) / 100.0),
            (frame.value("flicker", 12.0) / 100.0),
            frame.value("speed", 12.0),
            frame.value("seed", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn gate_weave(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            255.0,
            frame.value("horizontal", 4.0),
            frame.value("vertical", 3.0),
            ((frame.value("rotation", 0.08) * std::f64::consts::PI) / 180.0),
            frame.value("speed", 2.0),
            frame.value("seed", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn rgb_phosphor(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            257.0,
            frame.value("pitch", 3.0),
            (frame.value("maskStrength", 65.0) / 100.0),
            (frame.value("scanline", 20.0) / 100.0),
            frame.value("colorBleed", 1.5),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn pixel_sort(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            258.0,
            frame.value("threshold", 0.42),
            frame.value("length", 72.0),
            ((frame.value("direction", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("reverse", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn color_halftone(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            164.0,
            frame.value("radius", 8.0),
            ((frame.value("redAngle", 15.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("greenAngle", 45.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("blueAngle", 75.0) * std::f64::consts::PI) / 180.0),
            frame.value("monochrome", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn glowing_edges(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 6015231.0));
        Self::pack([
            165.0,
            frame.value("width", 1.5),
            frame.value("threshold", 0.08),
            frame.value("intensity", 2.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("invert", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn texturize(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            166.0,
            frame.value("scale", 64.0),
            frame.value("relief", 1.2),
            ((frame.value("lightDirection", 135.0) * std::f64::consts::PI) / 180.0),
            frame.value("contrast", 1.0),
            frame.value("evolution", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn tiles(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("groutColor", 1119521.0));
        Self::pack([
            167.0,
            frame.value("columns", 4.0),
            frame.value("rows", 4.0),
            (frame.value("offsetX", 0.0) / 100.0),
            (frame.value("offsetY", 0.0) / 100.0),
            frame.value("mirror", 1.0),
            (frame.value("grout", 2.0) / 100.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn cc_threshold(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            168.0,
            frame.value("level", 0.5),
            frame.value("softness", 0.02),
            frame.value("channel", 0.0),
            frame.value("invert", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn cc_toner(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("shadows", 1056840.0));
        let vector_1 = Self::color(frame, frame.value("midtones", 9134023.0));
        let vector_2 = Self::color(frame, frame.value("highlights", 16766624.0));
        Self::pack([
            169.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
            vector_2[0],
            vector_2[1],
            vector_2[2],
            frame.value("balance", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn cc_plastic(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7383295.0));
        Self::pack([
            170.0,
            frame.value("softness", 3.0),
            frame.value("height", 2.0),
            ((frame.value("lightDirection", 315.0) * std::f64::consts::PI) / 180.0),
            frame.value("specular", 1.5),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn cc_blobbylize(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7125247.0));
        Self::pack([
            171.0,
            frame.value("softness", 18.0),
            frame.value("threshold", 0.48),
            frame.value("cutAway", 0.08),
            ((frame.value("lightDirection", 315.0) * std::f64::consts::PI) / 180.0),
            frame.value("lightIntensity", 1.4),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }
}

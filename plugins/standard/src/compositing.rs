use crate::Effects;
use aster_effect_api::Frame;

impl Effects {
    pub(crate) fn set_channels(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            108.0,
            frame.value("red", 0.0),
            frame.value("green", 1.0),
            frame.value("blue", 2.0),
            frame.value("alpha", 3.0),
        ])
    }

    pub(crate) fn arithmetic(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            109.0,
            frame.value("operator", 0.0),
            frame.value("value", 0.1),
            frame.value("clamp", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn alpha_levels(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            110.0,
            frame.value("inputBlack", 0.0),
            frame.value("inputWhite", 1.0),
            frame.value("gamma", 1.0),
            frame.value("outputBlack", 0.0),
            frame.value("outputWhite", 1.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn remove_color_matting(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("backgroundColor", 0.0));
        Self::pack([
            111.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("amount", 100.0) / 100.0),
            frame.value("preserveLuminance", 1.0),
        ])
    }

    pub(crate) fn linear_color_key(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("keyColor", 65382.0));
        Self::pack([
            112.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("tolerance", 0.18),
            frame.value("softness", 0.08),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn color_range(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("targetColor", 4023807.0));
        Self::pack([
            113.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("fuzziness", 0.22),
            frame.value("minimumLuminance", 0.0),
            frame.value("maximumLuminance", 1.0),
            frame.value("softness", 0.08),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn matte_choker(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            114.0,
            frame.value("choke", 4.0),
            frame.value("softness", 2.0),
            frame.value("geometry", 0.0),
            frame.value("iterations", 1.0),
        ])
    }

    pub(crate) fn keylight(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("screenColor", 47467.0));
        Self::pack([
            115.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("screenGain", 1.0),
            frame.value("screenBalance", 0.5),
            frame.value("clipBlack", 0.04),
            frame.value("clipWhite", 0.92),
            frame.value("screenSoftness", 0.08),
            frame.value("despill", 0.75),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn shift_channels(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            204.0,
            frame.value("alphaSource", 4.0),
            frame.value("invert", 0.0),
            frame.value("preserveRgb", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn channel_combiner(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            205.0,
            frame.value("operation", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn solid_composite(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 1053985.0));
        Self::pack([
            206.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
        ])
    }

    pub(crate) fn premultiply_color(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([207.0, (frame.value("amount", 100.0) / 100.0)])
    }

    pub(crate) fn unpremultiply_color(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            208.0,
            frame.value("alphaFloor", 0.01),
            (frame.value("amount", 100.0) / 100.0),
        ])
    }

    pub(crate) fn alpha_from_luminance(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            209.0,
            frame.value("black", 0.0),
            frame.value("white", 1.0),
            frame.value("gamma", 1.0),
            frame.value("invert", 0.0),
            frame.value("combine", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn set_matte(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            210.0,
            frame.value("channel", 3.0),
            frame.value("threshold", 0.5),
            frame.value("softness", 0.1),
            frame.value("invert", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn hdr_clamp(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            211.0,
            frame.value("minimum", 0.0),
            frame.value("maximum", 1.0),
            frame.value("softKnee", 0.1),
            frame.value("luminanceOnly", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn key_cleaner(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            235.0,
            frame.value("radius", 2.0),
            (frame.value("strength", 75.0) / 100.0),
            frame.value("contrast", 1.15),
            (frame.value("reduceChatter", 65.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn screen_matte(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            236.0,
            frame.value("clipBlack", 0.04),
            frame.value("clipWhite", 0.94),
            frame.value("gamma", 1.0),
            frame.value("shrinkGrow", 0.0),
            frame.value("softness", 1.0),
            frame.value("invert", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn core_matte(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            237.0,
            frame.value("radius", 5.0),
            frame.value("threshold", 0.72),
            frame.value("softness", 0.08),
            (frame.value("density", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn despot(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            238.0,
            frame.value("radius", 3.0),
            frame.value("threshold", 0.5),
            frame.value("mode", 0.0),
            (frame.value("strength", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn edge_extend(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            239.0,
            frame.value("radius", 3.0),
            (frame.value("strength", 100.0) / 100.0),
            frame.value("alphaThreshold", 0.18),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn edge_color_blend(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            240.0,
            frame.value("radius", 4.0),
            (frame.value("amount", 70.0) / 100.0),
            frame.value("preserveLuminance", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn spill_killer(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("screenColor", 51320.0));
        Self::pack([
            241.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("amount", 85.0) / 100.0),
            frame.value("balance", 0.5),
            frame.value("range", 0.12),
            frame.value("preserveLuminance", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn wire_removal(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            242.0,
            (frame.value("startX", 40.0) / 100.0),
            (frame.value("startY", 20.0) / 100.0),
            (frame.value("endX", 60.0) / 100.0),
            (frame.value("endY", 80.0) / 100.0),
            frame.value("width", 8.0),
            frame.value("feather", 4.0),
            frame.value("sampleOffset", 14.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn chroma_key(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("keyColor", 65381.0));
        Self::pack([
            20.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("tolerance", 0.18),
            frame.value("softness", 0.08),
            frame.value("spill", 0.6),
        ])
    }

    pub(crate) fn luma_key(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            21.0,
            frame.value("mode", 0.0),
            frame.value("threshold", 0.5),
            frame.value("softness", 0.1),
        ])
    }

    pub(crate) fn spill_suppressor(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            22.0,
            frame.value("color", 0.0),
            frame.value("amount", 1.0),
            frame.value("range", 0.5),
        ])
    }

    pub(crate) fn outer_glow(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 5814783.0));
        Self::pack([
            132.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 75.0) / 100.0),
            frame.value("size", 24.0),
            (frame.value("spread", 12.0) / 100.0),
            frame.value("range", 0.5),
        ])
    }

    pub(crate) fn inner_glow(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16777215.0));
        Self::pack([
            133.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 65.0) / 100.0),
            frame.value("size", 18.0),
            (frame.value("choke", 8.0) / 100.0),
            frame.value("center", 0.0),
        ])
    }

    pub(crate) fn alpha_stroke(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7186175.0));
        Self::pack([
            134.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            frame.value("size", 6.0),
            frame.value("position", 0.0),
        ])
    }

    pub(crate) fn inner_shadow(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 528415.0));
        Self::pack([
            135.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 65.0) / 100.0),
            ((frame.value("angle", 135.0) * std::f64::consts::PI) / 180.0),
            frame.value("distance", 12.0),
            frame.value("size", 12.0),
            (frame.value("choke", 0.0) / 100.0),
        ])
    }

    pub(crate) fn bevel_emboss_style(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("highlightColor", 16777215.0));
        let vector_1 = Self::color(frame, frame.value("shadowColor", 1054507.0));
        Self::pack([
            136.0,
            frame.value("style", 0.0),
            (frame.value("depth", 100.0) / 100.0),
            frame.value("size", 8.0),
            ((frame.value("angle", 135.0) * std::f64::consts::PI) / 180.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("highlightOpacity", 75.0) / 100.0),
            vector_1[0],
            vector_1[1],
            vector_1[2],
            (frame.value("shadowOpacity", 65.0) / 100.0),
        ])
    }

    pub(crate) fn satin(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 3233423.0));
        Self::pack([
            137.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 45.0) / 100.0),
            ((frame.value("angle", 19.0) * std::f64::consts::PI) / 180.0),
            frame.value("distance", 14.0),
            frame.value("size", 18.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn color_overlay(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = (Self::color(frame, frame.value("color", 7172863.0)))
            .map(|channel| channel * frame.value("intensity", 1.0).clamp(0.0, 16.0));
        Self::pack([
            138.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 65.0) / 100.0),
            frame.value("blendMode", 0.0),
        ])
    }

    pub(crate) fn gradient_overlay(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("startColor", 2637199.0));
        let vector_1 = Self::color(frame, frame.value("endColor", 16742600.0));
        Self::pack([
            139.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            ((frame.value("angle", 90.0) * std::f64::consts::PI) / 180.0),
            vector_1[0],
            vector_1[1],
            vector_1[2],
            (frame.value("scale", 100.0) / 100.0),
            (frame.value("opacity", 75.0) / 100.0),
            frame.value("blendMode", 0.0),
        ])
    }

    pub(crate) fn refine_hard_matte(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            172.0,
            frame.value("radius", 2.0),
            (frame.value("edgeShift", 0.0) / 100.0),
            frame.value("contrast", 1.4),
            frame.value("clipBlack", 0.03),
            frame.value("clipWhite", 0.97),
            (frame.value("decontaminate", 35.0) / 100.0),
        ])
    }

    pub(crate) fn refine_soft_matte(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            173.0,
            frame.value("radius", 4.0),
            (frame.value("smoothness", 55.0) / 100.0),
            (frame.value("edgeShift", 0.0) / 100.0),
            frame.value("contrast", 1.0),
            (frame.value("decontaminate", 25.0) / 100.0),
            (frame.value("amount", 100.0) / 100.0),
        ])
    }

    pub(crate) fn matte_feather(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            174.0,
            frame.value("radius", 12.0),
            (frame.value("expand", 0.0) / 100.0),
            frame.value("gamma", 1.0),
            (frame.value("opacity", 100.0) / 100.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn matte_cleanup(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            175.0,
            frame.value("clipBlack", 0.04),
            frame.value("clipWhite", 0.96),
            frame.value("gamma", 1.0),
            frame.value("radius", 2.0),
            (frame.value("reduceChatter", 45.0) / 100.0),
            (frame.value("fillHoles", 25.0) / 100.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn edge_decontaminate(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("backgroundColor", 47467.0));
        Self::pack([
            176.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("amount", 70.0) / 100.0),
            frame.value("radius", 3.0),
            frame.value("edgeContrast", 1.0),
            frame.value("preserveLuminance", 1.0),
        ])
    }

    pub(crate) fn light_wrap(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 10476031.0));
        Self::pack([
            177.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("size", 18.0),
            frame.value("intensity", 1.0),
            (frame.value("edgeWidth", 65.0) / 100.0),
            frame.value("mode", 0.0),
            (frame.value("opacity", 75.0) / 100.0),
        ])
    }

    pub(crate) fn alpha_bevel(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("highlightColor", 16777215.0));
        let vector_1 = Self::color(frame, frame.value("shadowColor", 1054507.0));
        Self::pack([
            178.0,
            frame.value("size", 5.0),
            frame.value("depth", 1.2),
            ((frame.value("angle", 135.0) * std::f64::consts::PI) / 180.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("highlightOpacity", 70.0) / 100.0),
            vector_1[0],
            vector_1[1],
            vector_1[2],
            (frame.value("shadowOpacity", 60.0) / 100.0),
        ])
    }

    pub(crate) fn alpha_erode_dilate(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            179.0,
            frame.value("radius", 3.0),
            frame.value("operation", 0.0),
            (frame.value("softness", 15.0) / 100.0),
            frame.value("iterations", 1.0),
        ])
    }

    pub(crate) fn block_dissolve(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            81.0,
            (frame.value("completion", 50.0) / 100.0),
            frame.value("blockWidth", 64.0),
            frame.value("blockHeight", 36.0),
            (frame.value("softness", 4.0) / 100.0),
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn iris_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            82.0,
            (frame.value("completion", 50.0) / 100.0),
            frame.value("shape", 0.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("feather", 12.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn barn_doors(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            83.0,
            (frame.value("completion", 50.0) / 100.0),
            frame.value("direction", 0.0),
            (frame.value("center", 50.0) / 100.0),
            frame.value("feather", 8.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn gradient_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            84.0,
            (frame.value("completion", 50.0) / 100.0),
            (frame.value("softness", 12.0) / 100.0),
            frame.value("scale", 180.0),
            frame.value("complexity", 4.0),
            frame.value("evolution", 0.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn burn_film(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16739096.0));
        Self::pack([
            85.0,
            (frame.value("burn", 38.0) / 100.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("turbulence", 90.0),
            frame.value("edgeWidth", 26.0),
            frame.value("intensity", 2.4),
            frame.value("evolution", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn strobe_light(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16777215.0));
        Self::pack([
            86.0,
            frame.value("frequency", 8.0),
            (frame.value("dutyCycle", 35.0) / 100.0),
            frame.value("phase", 0.0),
            frame.value("operator", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
        ])
    }

    pub(crate) fn scatter(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            87.0,
            frame.value("horizontal", 18.0),
            frame.value("vertical", 18.0),
            frame.value("grain", 6.0),
            frame.value("seed", 1.0),
            frame.value("evolution", 0.0),
        ])
    }

    pub(crate) fn brush_strokes(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            88.0,
            ((frame.value("direction", 25.0) * std::f64::consts::PI) / 180.0),
            frame.value("length", 26.0),
            frame.value("roughness", 0.4),
            frame.value("grain", 48.0),
            frame.value("levels", 12.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    fn motion_path(frame: &dyn Frame, parameters: [f64; 5], span: f64) -> [f64; 16] {
        let mut op = Self::pack(parameters);
        for (index, pair) in op[5..11].chunks_exact_mut(2).enumerate() {
            let offset = span * (index + 1) as f64 / 3.0;
            pair.copy_from_slice(&frame.displacement(offset));
        }
        op
    }

    pub(crate) fn echo(frame: &dyn Frame) -> [f64; 16] {
        let interval = frame.value("echoTime", -0.033).clamp(-10.0, 10.0);
        let count = frame.round(frame.value("echoes", 8.0)).clamp(1.0, 128.0);
        Self::motion_path(
            frame,
            [
                34.0,
                interval,
                count,
                frame.value("decay", 0.8),
                frame.value("operator", 0.0),
            ],
            interval * count,
        )
    }

    pub(crate) fn posterize_time(frame: &dyn Frame) -> [f64; 16] {
        let held = frame.held_time();
        Self::pack([
            30.0,
            frame.value("frameRate", 12.0).clamp(1.0, 240.0),
            f64::from(held.is_some()),
            held.unwrap_or_default(),
        ])
    }

    pub(crate) fn motion_trails(frame: &dyn Frame) -> [f64; 16] {
        let duration = frame.value("duration", 0.35).clamp(0.0, 5.0);
        Self::motion_path(
            frame,
            [
                35.0,
                frame.value("samples", 12.0),
                duration,
                frame.value("decay", 0.82),
                0.0,
            ],
            -duration,
        )
    }

    pub(crate) fn clock_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            148.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("startAngle", -90.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("feather", 3.0) * std::f64::consts::PI) / 180.0),
            frame.value("counterClockwise", 0.0),
        ])
    }

    pub(crate) fn grid_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            149.0,
            (frame.value("completion", 50.0) / 100.0),
            frame.value("columns", 12.0),
            frame.value("rows", 7.0),
            (frame.value("border", 8.0) / 100.0),
            (frame.value("softness", 12.0) / 100.0),
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn jaws(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            150.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("direction", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("teeth", 12.0),
            (frame.value("toothDepth", 35.0) / 100.0),
            frame.value("feather", 3.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn light_wipe(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 11066623.0));
        Self::pack([
            151.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("direction", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 80.0),
            frame.value("intensity", 2.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("feather", 12.0),
        ])
    }

    pub(crate) fn line_sweep(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            152.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("direction", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 12.0),
            frame.value("feather", 8.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn scale_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            153.0,
            (frame.value("completion", 50.0) / 100.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("feather", 12.0),
        ])
    }

    pub(crate) fn twister(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            154.0,
            (frame.value("completion", 50.0) / 100.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("twists", 1.5),
            frame.value("radius", 640.0),
            frame.value("feather", 32.0),
        ])
    }

    pub(crate) fn card_wipe(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("backColor", 2699853.0));
        Self::pack([
            155.0,
            (frame.value("completion", 50.0) / 100.0),
            frame.value("columns", 12.0),
            frame.value("rows", 7.0),
            (frame.value("randomness", 75.0) / 100.0),
            frame.value("seed", 1.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("backOpacity", 90.0) / 100.0),
        ])
    }

    pub(crate) fn linear_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            10.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("feather", 0.0),
            frame.value("bend", 0.0),
            frame.value("bendWidth", 1600.0),
            ((frame.value("bendPhase", 0.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("bendSpeed", 0.0) * std::f64::consts::PI) / 180.0),
        ])
    }

    pub(crate) fn radial_wipe(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            11.0,
            (frame.value("completion", 50.0) / 100.0),
            ((frame.value("startAngle", 0.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("feather", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("counterClockwise", 0.0),
        ])
    }
}

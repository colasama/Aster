use crate::Effects;
use aster_effect_api::Frame;

impl Effects {
    pub(crate) fn channel_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            116.0,
            frame.value("red", 8.0),
            frame.value("green", 8.0),
            frame.value("blue", 8.0),
            frame.value("alpha", 0.0),
        ])
    }

    pub(crate) fn cross_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            117.0,
            frame.value("horizontal", 18.0),
            frame.value("vertical", 18.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn smart_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            118.0,
            frame.value("radius", 14.0),
            frame.value("threshold", 0.12),
            frame.value("mode", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vector_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            119.0,
            frame.value("amount", 24.0),
            ((frame.value("angleBias", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("map", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn radial_fast_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            120.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            (frame.value("amount", 18.0) / 100.0),
            frame.value("mode", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn high_pass(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            121.0,
            frame.value("radius", 8.0),
            frame.value("contrast", 1.0),
            frame.value("monochrome", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn sharpen_edges(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            122.0,
            (frame.value("amount", 80.0) / 100.0),
            frame.value("radius", 1.5),
            frame.value("threshold", 0.03),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn compound_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            123.0,
            frame.value("maximumRadius", 36.0),
            frame.value("map", 0.0),
            frame.value("invert", 0.0),
            frame.value("stretch", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn fast_bokeh(frame: &dyn Frame) -> [f64; 16] {
        let blades = Self::choice(
            frame,
            frame.value("irisShape", 5.0),
            &[3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 64.0],
            6.0,
        );
        let samples = Self::choice(
            frame,
            frame.value("quality", 1.0),
            &[16.0, 24.0, 32.0],
            24.0,
        );
        Self::pack([
            268.0,
            frame.value("radius", 40.0),
            frame.value("depthSource", 0.0),
            if frame.value("invertDepth", 0.0) > 0.5 {
                -1.0
            } else {
                1.0
            },
            frame.value("focus", 0.25),
            frame.value("focusRange", 0.12).max(0.001),
            frame.value("focusCenterX", 50.0) / 100.0,
            frame.value("focusCenterY", 50.0) / 100.0,
            blades,
            frame.value("irisRotation", 0.0) * std::f64::consts::PI / 180.0,
            frame.value("irisRoundness", 0.0) / 100.0,
            frame.value("irisAspect", 1.0),
            (frame.value("highlightGain", 0.0) / 100.0) * 8.0,
            frame.value("highlightThreshold", 0.85),
            frame.value("highlightSaturation", 100.0) / 100.0,
            samples,
        ])
    }

    fn choice(frame: &dyn Frame, value: f64, values: &[f64], fallback: f64) -> f64 {
        let index = frame.round(value);
        if index >= 0.0 && index < values.len() as f64 {
            values[index as usize]
        } else {
            fallback
        }
    }
    pub(crate) fn gaussian_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            101.0,
            frame.value("radius", 18.0),
            0.0,
            frame.value("repeatEdge", 1.0),
        ])
    }

    pub(crate) fn kawase_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            101.0,
            frame.value("radius", 24.0),
            1.0,
            frame.value("iterations", 4.0),
        ])
    }

    pub(crate) fn directional_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            18.0,
            frame.value("length", 24.0),
            ((frame.value("direction", 0.0) * std::f64::consts::PI) / 180.0),
        ])
    }

    pub(crate) fn radial_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            19.0,
            (frame.value("amount", 12.0) / 100.0),
            frame.value("mode", 0.0),
        ])
    }

    pub(crate) fn bilateral_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            33.0,
            frame.value("radius", 12.0),
            frame.value("threshold", 0.12),
        ])
    }

    pub(crate) fn sharpen(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            17.0,
            (frame.value("amount", 60.0) / 100.0),
            frame.value("radius", 1.5),
            (frame.value("threshold", 0.0) / 255.0),
        ])
    }

    pub(crate) fn detail_preserving_upscale(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            219.0,
            frame.value("scale", 2.0),
            (frame.value("detail", 60.0) / 100.0),
            frame.value("noiseReduction", 0.025),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn reduce_interlace_flicker(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            220.0,
            frame.value("radius", 1.0),
            (frame.value("strength", 65.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn deband(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            221.0,
            frame.value("radius", 6.0),
            frame.value("threshold", 0.018),
            (frame.value("dither", 35.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn denoise(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            222.0,
            frame.value("radius", 2.0),
            frame.value("threshold", 0.08),
            (frame.value("strength", 75.0) / 100.0),
            (frame.value("preserveDetail", 35.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn clarity(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            223.0,
            frame.value("radius", 12.0),
            frame.value("amount", 0.45),
            (frame.value("midtoneBias", 70.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn local_contrast(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            224.0,
            frame.value("radius", 36.0),
            frame.value("amount", 0.6),
            frame.value("threshold", 0.015),
            (frame.value("protectHighlights", 65.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn smart_sharpen(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            225.0,
            frame.value("radius", 1.4),
            (frame.value("amount", 90.0) / 100.0),
            frame.value("threshold", 0.025),
            frame.value("remove", 0.0),
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn frequency_separation(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            226.0,
            frame.value("radius", 8.0),
            frame.value("view", 2.0),
            frame.value("detail", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn bezier_warp(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            196.0,
            frame.value("topBend", 0.0),
            frame.value("bottomBend", 0.0),
            frame.value("leftBend", 0.0),
            frame.value("rightBend", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn flo_motion(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            197.0,
            (frame.value("knot1X", 35.0) / 100.0),
            (frame.value("knot1Y", 50.0) / 100.0),
            frame.value("amount1", 80.0),
            (frame.value("knot2X", 65.0) / 100.0),
            (frame.value("knot2Y", 50.0) / 100.0),
            frame.value("amount2", -80.0),
            frame.value("radius", 260.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn griddler(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            198.0,
            frame.value("tileWidth", 160.0),
            frame.value("tileHeight", 160.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("scale", 100.0) / 100.0),
            frame.value("offsetX", 0.0),
            frame.value("offsetY", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn power_pin(frame: &dyn Frame) -> [f64; 16] {
        let x = frame.value("upperLeftX", 0.0) / 100.0;
        let y = frame.value("upperLeftY", 0.0) / 100.0;
        let r = frame.value("upperRightX", 100.0) / 100.0 - x;
        let s = frame.value("upperRightY", 0.0) / 100.0 - y;
        let u = frame.value("lowerLeftX", 0.0) / 100.0 - x;
        let v = frame.value("lowerLeftY", 100.0) / 100.0 - y;
        let w = frame.value("lowerRightX", 100.0) / 100.0 - x;
        let h = frame.value("lowerRightY", 100.0) / 100.0 - y;
        // Inverse homography in coordinates relative to the top-left pin.
        // Express the opposite pin in the basis of the two adjacent edges.
        let det = r * v - u * s;
        let a = w * v - u * h;
        let b = r * h - w * s;
        let k = a + b - det;
        if det.abs().min(a.abs()).min(b.abs()).min(k.abs()) < 1e-9 {
            // A collapsed edge or three collinear pins cannot define a projection.
            return Self::pack([199.0]);
        }
        Self::pack([
            199.0,
            x,
            y,
            frame.value("perspective", 1.0),
            v / det,
            -u / det,
            -s / det,
            r / det,
            k / a,
            k / b,
            frame.value("blend", 100.0) / 100.0,
        ])
    }

    pub(crate) fn ripple_pulse(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            200.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("radius", 280.0),
            frame.value("waveWidth", 80.0),
            frame.value("amplitude", 28.0),
            frame.value("speed", 1.0),
            ((frame.value("phase", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("decay", 1.2),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn slant(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            201.0,
            ((frame.value("slant", 24.0) * std::f64::consts::PI) / 180.0),
            (frame.value("floor", 50.0) / 100.0),
            frame.value("axis", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn smear(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            202.0,
            (frame.value("fromX", 35.0) / 100.0),
            (frame.value("fromY", 50.0) / 100.0),
            (frame.value("toX", 65.0) / 100.0),
            (frame.value("toY", 50.0) / 100.0),
            frame.value("radius", 180.0),
            (frame.value("amount", 100.0) / 100.0),
            frame.value("feather", 60.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn split(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            203.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("distance", 80.0),
            frame.value("feather", 12.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn displacement_map(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            26.0,
            frame.value("horizontal", 25.0),
            frame.value("vertical", 25.0),
            frame.value("channel", 0.0),
        ])
    }

    pub(crate) fn turbulent_displace(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            25.0,
            frame.value("amount", 50.0),
            frame.value("size", 100.0),
            frame.value("complexity", 2.0),
            frame.value("evolution", 0.0),
        ])
    }

    pub(crate) fn wave_warp(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            7.0,
            frame.value("height", 24.0),
            frame.value("width", 320.0),
            ((frame.value("direction", 90.0) * std::f64::consts::PI) / 180.0),
            frame.value("speed", 1.0),
            frame.value("waveType", 0.0),
        ])
    }

    pub(crate) fn twirl(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            5.0,
            ((frame.value("angle", 60.0) * std::f64::consts::PI) / 180.0),
            frame.value("radius", 280.0),
        ])
    }

    pub(crate) fn bulge(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            6.0,
            frame.value("radius", 300.0),
            frame.value("height", 0.5),
            frame.value("taper", 1.0),
        ])
    }

    pub(crate) fn chromatic(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            103.0,
            frame.value("amount", 6.0),
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("falloff", 1.0),
        ])
    }

    pub(crate) fn transform(frame: &dyn Frame) -> [f64; 16] {
        let mut op = Self::pack([
            24.0,
            frame.value("positionX", 0.0),
            frame.value("positionY", 0.0),
            frame.value("scale", 100.0) / 100.0,
            frame.value("rotation", 0.0).to_radians(),
        ]);
        let half_span =
            frame.value("shutter", 0.0).clamp(0.0, 720.0) * frame.frame_duration() / 720.0;
        if half_span > 0.0 {
            let pose = |seconds| {
                let sample = |key, default| frame.value_at_offset(key, default, seconds);
                let (sin, cos) = (-sample("rotation", 0.0)).to_radians().sin_cos();
                let scale = (sample("scale", 100.0) / 100.0).max(0.001);
                let x = sample("positionX", 0.0);
                let y = sample("positionY", 0.0);
                [
                    cos / scale,
                    sin / scale,
                    (y * sin - x * cos) / scale,
                    -(x * sin + y * cos) / scale,
                ]
            };
            let start = pose(-half_span);
            let end = pose(half_span);
            // Half the displacement between inverse affine maps in source pixels.
            for i in 0..4 {
                op[8 + i] = (end[i] - start[i]) * 0.5;
            }
        }
        op
    }

    pub(crate) fn crop(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            263.0,
            (frame.value("left", 0.0) / 100.0),
            (frame.value("right", 0.0) / 100.0),
            (frame.value("top", 0.0) / 100.0),
            (frame.value("bottom", 0.0) / 100.0),
            frame.value("feather", 0.0),
            frame.value("invert", 0.0),
        ])
    }

    pub(crate) fn letterbox(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 0.0));
        Self::pack([
            264.0,
            frame.value("aspect", 0.0),
            frame.value("customRatio", 2.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            frame.value("feather", 0.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn edge_feather(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            265.0,
            frame.value("width", 72.0),
            frame.value("shape", 0.0),
            frame.value("curve", 1.4),
            (frame.value("amount", 100.0) / 100.0),
        ])
    }

    pub(crate) fn overscan(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            266.0,
            (frame.value("scale", 103.0) / 100.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("mirrorEdges", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_rotate_sphere(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            243.0,
            ((frame.value("yaw", 0.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("pitch", 0.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("roll", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_plane_to_sphere(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            244.0,
            ((frame.value("fieldOfView", 90.0) * std::f64::consts::PI) / 180.0),
            (frame.value("curvature", 100.0) / 100.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_chromatic_aberrations(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            245.0,
            (frame.value("redShift", 0.32) / 360.0),
            (frame.value("blueShift", -0.32) / 360.0),
            frame.value("polarFalloff", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_digital_glitch(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            246.0,
            frame.value("amount", 32.0),
            frame.value("bandSize", 48.0),
            frame.value("speed", 8.0),
            frame.value("colorSplit", 6.0),
            frame.value("seed", 1.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_color_gradients(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("northColor", 3234507.0));
        let vector_1 = Self::color(frame, frame.value("southColor", 16742973.0));
        Self::pack([
            247.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("intensity", 0.45),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_glow(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            248.0,
            frame.value("threshold", 0.72),
            frame.value("radius", 18.0),
            frame.value("intensity", 0.8),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_blur(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            249.0,
            frame.value("horizontal", 12.0),
            frame.value("vertical", 8.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vr_fractal_noise(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            250.0,
            frame.value("scale", 5.0),
            frame.value("evolution", 0.35),
            frame.value("contrast", 1.4),
            frame.value("brightness", 0.0),
            (frame.value("opacity", 45.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn spherize(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            124.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("radius", 320.0),
            (frame.value("amount", 75.0) / 100.0),
        ])
    }

    pub(crate) fn optics_compensation(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            125.0,
            (frame.value("fieldOfView", 55.0) / 180.0),
            frame.value("direction", 0.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            (frame.value("scale", 100.0) / 100.0),
        ])
    }

    pub(crate) fn bend_it(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            126.0,
            (frame.value("startX", 50.0) / 100.0),
            (frame.value("startY", 20.0) / 100.0),
            (frame.value("endX", 50.0) / 100.0),
            (frame.value("endY", 80.0) / 100.0),
            frame.value("bend", 120.0),
        ])
    }

    pub(crate) fn cylinder(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            127.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("radius", 480.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("curvature", 100.0) / 100.0),
        ])
    }

    pub(crate) fn sphere(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            128.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("radius", 420.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("magnification", 100.0) / 100.0),
        ])
    }

    pub(crate) fn mesh_warp(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            129.0,
            frame.value("horizontal", 32.0),
            frame.value("vertical", 32.0),
            frame.value("columns", 4.0),
            frame.value("rows", 4.0),
            ((frame.value("phase", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn warp(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            130.0,
            frame.value("style", 0.0),
            (frame.value("bend", 35.0) / 100.0),
            (frame.value("horizontal", 0.0) / 100.0),
            (frame.value("vertical", 0.0) / 100.0),
            ((frame.value("axis", 0.0) * std::f64::consts::PI) / 180.0),
        ])
    }

    pub(crate) fn page_turn(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("backColor", 5859206.0));
        Self::pack([
            131.0,
            (frame.value("completion", 45.0) / 100.0),
            ((frame.value("angle", -28.0) * std::f64::consts::PI) / 180.0),
            frame.value("radius", 90.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("backOpacity", 85.0) / 100.0),
        ])
    }
}

use crate::Effects;
use aster_effect_api::Frame;

impl Effects {
    pub(crate) fn fractal_noise(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            16.0,
            frame.value("contrast", 1.2),
            frame.value("brightness", 0.0),
            frame.value("scale", 180.0),
            frame.value("complexity", 4.0),
            frame.value("evolution", 0.0),
            frame.value("fractalType", 0.0),
        ])
    }

    pub(crate) fn four_color_gradient(frame: &dyn Frame) -> [f64; 16] {
        // Decode the four sRGB swatches once before interpolation in linear light.
        let swatch = |key: &str, fallback: u32| {
            Self::color(frame, frame.value(key, f64::from(fallback))).map(|channel| {
                if channel <= 0.04045 {
                    channel / 12.92
                } else {
                    ((channel + 0.055) / 1.055).powf(2.4)
                }
            })
        };
        let vector_0 = swatch("color1", 0x172968);
        let vector_1 = swatch("color2", 0x723dd8);
        let vector_2 = swatch("color3", 0x189bc0);
        let vector_3 = swatch("color4", 0x0b1029);
        Self::pack([
            15.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("blend", 0.5),
            vector_1[0],
            vector_1[1],
            vector_1[2],
            0.0,
            vector_2[0],
            vector_2[1],
            vector_2[2],
            0.0,
            vector_3[0],
            vector_3[1],
            vector_3[2],
        ])
    }

    pub(crate) fn checkerboard(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color1", 1316900.0));
        let vector_1 = Self::color(frame, frame.value("color2", 3359335.0));
        Self::pack([
            13.0,
            frame.value("size", 80.0),
            (frame.value("opacity", 100.0) / 100.0),
            0.0,
            vector_0[0],
            vector_0[1],
            vector_0[2],
            0.0,
            vector_1[0],
            vector_1[1],
            vector_1[2],
        ])
    }

    pub(crate) fn grid(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7308983.0));
        Self::pack([
            14.0,
            frame.value("width", 120.0),
            frame.value("height", 120.0),
            frame.value("border", 2.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn ellipse(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 6667775.0));
        Self::pack([
            212.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("width", 480.0),
            frame.value("height", 280.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("thickness", 12.0),
            frame.value("feather", 2.0),
            frame.value("mode", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn stroke(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7854335.0));
        Self::pack([
            213.0,
            (frame.value("startX", 20.0) / 100.0),
            (frame.value("startY", 65.0) / 100.0),
            (frame.value("controlX", 50.0) / 100.0),
            (frame.value("controlY", 20.0) / 100.0),
            (frame.value("endX", 80.0) / 100.0),
            (frame.value("endY", 65.0) / 100.0),
            frame.value("width", 14.0),
            frame.value("feather", 3.0),
            (frame.value("start", 0.0) / 100.0),
            (frame.value("end", 100.0) / 100.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn vegas(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16732120.0));
        Self::pack([
            214.0,
            frame.value("edgeRadius", 2.0),
            frame.value("segmentLength", 48.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 6.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn scribble(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16314840.0));
        Self::pack([
            215.0,
            frame.value("spacing", 32.0),
            ((frame.value("angle", -25.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 3.0),
            frame.value("wiggle", 12.0),
            frame.value("evolution", 0.5),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 80.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn write_on(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16762967.0));
        Self::pack([
            216.0,
            (frame.value("startX", 20.0) / 100.0),
            (frame.value("startY", 50.0) / 100.0),
            (frame.value("endX", 80.0) / 100.0),
            (frame.value("endY", 50.0) / 100.0),
            (frame.value("progress", 60.0) / 100.0),
            frame.value("width", 18.0),
            frame.value("feather", 4.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn eyedropper_fill(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 6281215.0));
        Self::pack([
            217.0,
            (frame.value("sampleX", 50.0) / 100.0),
            (frame.value("sampleY", 50.0) / 100.0),
            frame.value("tolerance", 0.18),
            frame.value("softness", 0.08),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn paint_bucket(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16740191.0));
        Self::pack([
            218.0,
            (frame.value("seedX", 50.0) / 100.0),
            (frame.value("seedY", 50.0) / 100.0),
            frame.value("tolerance", 0.2),
            frame.value("softness", 0.08),
            frame.value("radius", 720.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn offset(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            73.0,
            frame.value("shiftX", 0.0),
            frame.value("shiftY", 0.0),
            frame.value("wrapEdges", 1.0),
        ])
    }

    pub(crate) fn magnify(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            74.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("magnification", 2.0),
            frame.value("size", 280.0),
            frame.value("feather", 48.0),
            frame.value("shape", 0.0),
        ])
    }

    pub(crate) fn ripple(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            75.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("height", 18.0),
            frame.value("width", 120.0),
            frame.value("radius", 600.0),
            frame.value("phase", 0.0),
            frame.value("speed", 1.0),
        ])
    }

    pub(crate) fn corner_pin(frame: &dyn Frame) -> [f64; 16] {
        // The rows of the inverse homography are lines in destination space.
        // U=0 and V=0 at the left and top edges. Set U(D)=V(D), then construct
        // W so U=W on the right and V=W along the bottom.
        let point = |x, y, dx, dy| [frame.value(x, dx) * 0.01, frame.value(y, dy) * 0.01, 1.0];
        let a = point("upperLeftX", "upperLeftY", 0.0, 0.0);
        let b = point("upperRightX", "upperRightY", 100.0, 0.0);
        let c = point("lowerLeftX", "lowerLeftY", 0.0, 100.0);
        let d = point("lowerRightX", "lowerRightY", 100.0, 100.0);
        let line = |p: [f64; 3], q: [f64; 3]| [p[1] - q[1], q[0] - p[0], p[0] * q[1] - p[1] * q[0]];
        let at = |l: [f64; 3], p: [f64; 3]| l[0] * p[0] + l[1] * p[1] + l[2];
        let left = line(a, c);
        let top = line(a, b);
        let right = line(b, d);
        let u = left.map(|x| x * at(top, d) * at(right, c));
        let v = top.map(|x| x * at(left, d) * at(right, c));
        let w: [f64; 3] = std::array::from_fn(|i| u[i] + right[i] * at(top, c) * at(left, d));
        Self::pack([
            76.0,
            u[0],
            u[1],
            u[2],
            v[0],
            v[1],
            v[2],
            0.0,
            w[0],
            w[1],
            w[2],
            frame.value("blend", 100.0) / 100.0,
        ])
    }

    pub(crate) fn lens_flare(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 11063295.0));
        Self::pack([
            77.0,
            (frame.value("centerX", 58.0) / 100.0),
            (frame.value("centerY", 38.0) / 100.0),
            frame.value("brightness", 1.8),
            frame.value("scale", 180.0),
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("lensType", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn cell_pattern(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color1", 1058390.0));
        let vector_1 = Self::color(frame, frame.value("color2", 7265023.0));
        Self::pack([
            78.0,
            frame.value("cellSize", 120.0),
            frame.value("contrast", 1.4),
            frame.value("evolution", 0.0),
            frame.value("pattern", 0.0),
            frame.value("invert", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn rainfall(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 11065599.0));
        Self::pack([
            79.0,
            frame.value("density", 1.0),
            frame.value("speed", 900.0),
            ((frame.value("direction", 78.0) * std::f64::consts::PI) / 180.0),
            frame.value("length", 48.0),
            frame.value("width", 1.5),
            frame.value("seed", 1.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 70.0) / 100.0),
        ])
    }

    pub(crate) fn snowfall(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 15267071.0));
        Self::pack([
            80.0,
            frame.value("density", 1.0),
            frame.value("speed", 140.0),
            frame.value("size", 5.0),
            frame.value("wind", 55.0),
            frame.value("turbulence", 24.0),
            frame.value("seed", 1.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 85.0) / 100.0),
        ])
    }

    pub(crate) fn iris_silk(frame: &dyn Frame) -> [f64; 16] {
        let cool = Self::color(frame, frame.gradient_color("cool", f64::from(0x5236ff)));
        let warm = Self::color(frame, frame.gradient_color("warm", f64::from(0xff734d)));
        Self::pack([
            269.0,
            frame.value("centerX", 50.0) / 100.0,
            frame.value("centerY", 50.0) / 100.0,
            frame.value("scale", 90.0).max(1.0) / 100.0,
            frame.value("phase", 18.0).to_radians(),
            frame.value("folds", 100.0) / 100.0,
            frame.value("fibers", 100.0) / 100.0,
            frame.value("blend", 100.0) / 100.0,
            cool[0],
            cool[1],
            cool[2],
            0.0,
            warm[0],
            warm[1],
            warm[2],
        ])
    }

    pub(crate) fn multi_stop_gradient(frame: &dyn Frame) -> [f64; 16] {
        let mut stops = [
            [0.0, frame.gradient_color("color1", f64::from(0x38cddd))],
            [
                frame.value("position2", 25.0) / 100.0,
                frame.gradient_color("color2", f64::from(0xd9f3f2)),
            ],
            [
                frame.value("position3", 50.0) / 100.0,
                frame.gradient_color("color3", f64::from(0xe757a4)),
            ],
            [
                frame.value("position4", 80.0) / 100.0,
                frame.gradient_color("color4", f64::from(0x0784d5)),
            ],
            [1.0, frame.gradient_color("color5", f64::from(0x021a2b))],
        ];
        for stop in &mut stops {
            stop[0] = stop[0].clamp(0.0, 1.0);
            stop[1] = f64::from(frame.round(stop[1]).clamp(0.0, 16_777_215.0) as u32);
        }
        // Equal-position stops retain authored order, including signed zero.
        stops.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap_or(std::cmp::Ordering::Equal));
        Self::pack([
            267.0,
            frame.value("startX", 0.0) / 100.0,
            frame.value("startY", 50.0) / 100.0,
            frame.value("endX", 100.0) / 100.0,
            frame.value("endY", 50.0) / 100.0,
            stops[0][1],
            stops[1][1],
            stops[2][1],
            stops[3][1],
            stops[4][1],
            stops[1][0],
            stops[2][0],
            stops[3][0],
            frame.value("interpolation", 0.0),
            frame.value("blend", 100.0) / 100.0,
            frame.value("mapping", 0.0),
        ])
    }

    pub(crate) fn ball_action(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            65.0,
            frame.value("gridSize", 36.0),
            (frame.value("ballSize", 72.0) / 100.0),
            frame.value("scatter", 0.0),
            ((frame.value("twist", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn hex_tile(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            66.0,
            frame.value("tileSize", 64.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            (frame.value("scale", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn beam(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("startColor", 15268863.0));
        let vector_1 = Self::color(frame, frame.value("endColor", 3314687.0));
        Self::pack([
            67.0,
            (frame.value("startX", 25.0) / 100.0),
            (frame.value("startY", 50.0) / 100.0),
            (frame.value("endX", 75.0) / 100.0),
            (frame.value("endY", 50.0) / 100.0),
            frame.value("thickness", 12.0),
            frame.value("softness", 8.0),
            frame.value("intensity", 2.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
            vector_1[0],
            vector_1[1],
            vector_1[2],
        ])
    }

    pub(crate) fn radio_waves(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 5687551.0));
        Self::pack([
            68.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("frequency", 6.0),
            frame.value("speed", 120.0),
            frame.value("width", 4.0),
            frame.value("intensity", 1.5),
            (frame.value("fade", 65.0) / 100.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn advanced_lightning(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 12445951.0));
        Self::pack([
            69.0,
            (frame.value("startX", 28.0) / 100.0),
            (frame.value("startY", 20.0) / 100.0),
            (frame.value("endX", 72.0) / 100.0),
            (frame.value("endY", 80.0) / 100.0),
            frame.value("amplitude", 48.0),
            frame.value("frequency", 8.0),
            frame.value("evolution", 0.0),
            frame.value("thickness", 2.5),
            frame.value("glow", 22.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn circle(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 5417215.0));
        Self::pack([
            70.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("radius", 240.0),
            frame.value("thickness", 12.0),
            frame.value("feather", 2.0),
            frame.value("mode", 0.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 100.0) / 100.0),
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn star_burst(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7387135.0));
        Self::pack([
            71.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("rays", 24.0),
            frame.value("radius", 420.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("sharpness", 12.0),
            frame.value("intensity", 1.2),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn polar_coordinates(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            72.0,
            frame.value("mode", 0.0),
            (frame.value("interpolation", 100.0) / 100.0),
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            ((frame.value("rotation", 0.0) * std::f64::consts::PI) / 180.0),
        ])
    }

    pub(crate) fn light_rays(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 12118015.0));
        Self::pack([
            180.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("length", 240.0),
            frame.value("threshold", 0.55),
            frame.value("intensity", 1.5),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 100.0) / 100.0),
        ])
    }

    pub(crate) fn spotlight(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16771260.0));
        let angle = frame
            .value("coneAngle", 38.0)
            .to_radians()
            .clamp(0.0, std::f64::consts::PI);
        let feather = frame.value("feather", 12.0).to_radians().abs();
        let outer = (angle + feather).min(std::f64::consts::PI).cos();
        let inner = (angle - feather).max(0.0).cos();
        Self::pack([
            181.0,
            (frame.value("sourceX", 50.0) / 100.0),
            (frame.value("sourceY", 15.0) / 100.0),
            (frame.value("targetX", 50.0) / 100.0),
            (frame.value("targetY", 65.0) / 100.0),
            inner.max(outer + 0.000001),
            outer,
            frame.value("falloff", 1.5),
            frame.value("intensity", 1.4),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn light_leak(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("colorA", 16731702.0));
        let vector_1 = Self::color(frame, frame.value("colorB", 16762458.0));
        Self::pack([
            182.0,
            ((frame.value("angle", 18.0) * std::f64::consts::PI) / 180.0),
            frame.value("width", 0.32),
            frame.value("softness", 0.45),
            frame.value("intensity", 1.2),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            vector_1[0],
            vector_1[1],
            vector_1[2],
            frame.value("speed", 0.35),
            frame.value("seed", 1.0),
            (frame.value("blend", 75.0) / 100.0),
        ])
    }

    pub(crate) fn anamorphic_flare(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7913471.0));
        Self::pack([
            183.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            ((frame.value("angle", 0.0) * std::f64::consts::PI) / 180.0),
            frame.value("length", 640.0),
            frame.value("width", 6.0),
            frame.value("intensity", 2.0),
            frame.value("ghosts", 0.55),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn volumetric_fog(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7902407.0));
        Self::pack([
            184.0,
            (frame.value("density", 45.0) / 100.0),
            frame.value("scale", 280.0),
            frame.value("height", 1.3),
            frame.value("speedX", 18.0),
            frame.value("speedY", -4.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 75.0) / 100.0),
        ])
    }

    pub(crate) fn caustics(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 7985407.0));
        Self::pack([
            185.0,
            frame.value("scale", 90.0),
            frame.value("speed", 1.2),
            frame.value("complexity", 3.0),
            frame.value("intensity", 1.4),
            frame.value("depth", 0.8),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 70.0) / 100.0),
        ])
    }

    pub(crate) fn god_rays(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 16771003.0));
        Self::pack([
            186.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 20.0) / 100.0),
            frame.value("density", 0.75),
            frame.value("decay", 0.92),
            frame.value("weight", 0.28),
            frame.value("threshold", 0.6),
            frame.value("exposure", 1.2),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn laser(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 5297407.0));
        Self::pack([
            187.0,
            (frame.value("startX", 20.0) / 100.0),
            (frame.value("startY", 50.0) / 100.0),
            (frame.value("endX", 80.0) / 100.0),
            (frame.value("endY", 50.0) / 100.0),
            frame.value("core", 2.0),
            frame.value("glow", 18.0),
            frame.value("intensity", 2.5),
            frame.value("pulse", 0.35),
            frame.value("speed", 3.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
        ])
    }

    pub(crate) fn particle_world(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            36.0,
            frame.value("birthRate", 2.0),
            frame.value("longevity", 3.0),
            frame.value("velocity", 1.0),
            frame.value("gravity", 0.5),
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn bubbles(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 12381439.0));
        Self::pack([
            156.0,
            frame.value("amount", 55.0),
            frame.value("size", 14.0),
            frame.value("speed", 85.0),
            frame.value("wobble", 18.0),
            frame.value("refraction", 0.65),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn drizzle(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 8374527.0));
        Self::pack([
            157.0,
            frame.value("rate", 3.0),
            frame.value("radius", 42.0),
            frame.value("width", 3.0),
            frame.value("speed", 120.0),
            frame.value("disturbance", 0.7),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn hair(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 14018559.0));
        Self::pack([
            158.0,
            frame.value("density", 32.0),
            frame.value("length", 48.0),
            frame.value("thickness", 1.5),
            ((frame.value("direction", -90.0) * std::f64::consts::PI) / 180.0),
            frame.value("wave", 18.0),
            frame.value("speed", 2.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("opacity", 85.0) / 100.0),
        ])
    }

    pub(crate) fn mr_mercury(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 11458815.0));
        Self::pack([
            159.0,
            (frame.value("producerX", 50.0) / 100.0),
            (frame.value("producerY", 45.0) / 100.0),
            frame.value("blobSize", 54.0),
            frame.value("velocity", 120.0),
            frame.value("gravity", 80.0),
            frame.value("viscosity", 1.3),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn particle_systems_ii(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 8440063.0));
        Self::pack([
            160.0,
            (frame.value("producerX", 50.0) / 100.0),
            (frame.value("producerY", 50.0) / 100.0),
            frame.value("birthRate", 4.0),
            frame.value("longevity", 2.5),
            frame.value("velocity", 180.0),
            ((frame.value("direction", -90.0) * std::f64::consts::PI) / 180.0),
            ((frame.value("spread", 45.0) * std::f64::consts::PI) / 180.0),
            frame.value("gravity", 120.0),
            frame.value("size", 5.0),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn pixel_polly(frame: &dyn Frame) -> [f64; 16] {
        let seed = frame.value("seed", 1.0);
        let mut op = Self::pack([
            161.0,
            frame.value("completion", 45.0) / 100.0,
            frame.value("tileSize", 42.0),
            frame.value("scatter", 360.0),
            frame.value("gravity", 280.0),
            frame.value("randomness", 1.0),
            seed,
            frame.value("fade", 20.0) / 100.0,
        ]);
        // Four seeded velocity axes and their opposite directions describe all
        // eight trajectories. Store x and y separately for vectorized inversion.
        let mut state = (seed as f32).to_bits();
        for i in 0..4 {
            state = state.wrapping_mul(747_796_405).wrapping_add(2_891_336_453);
            let jitter = f64::from(state >> 16) / 65536.0;
            let speed = 0.35 + 0.65 * f64::from(state & 65535) / 65536.0;
            let angle = (i as f64 + 0.75 * jitter) * std::f64::consts::FRAC_PI_4;
            let (sine, cosine) = angle.sin_cos();
            op[8 + i] = cosine * speed;
            op[12 + i] = sine * speed;
        }
        op
    }

    pub(crate) fn scatterize(frame: &dyn Frame) -> [f64; 16] {
        Self::pack([
            162.0,
            frame.value("scatterX", 80.0),
            frame.value("scatterY", 80.0),
            frame.value("grain", 48.0),
            ((frame.value("twist", 12.0) * std::f64::consts::PI) / 180.0),
            frame.value("evolution", 0.0),
            (frame.value("blend", 100.0) / 100.0),
            frame.value("seed", 1.0),
        ])
    }

    pub(crate) fn wave_world(frame: &dyn Frame) -> [f64; 16] {
        let vector_0 = Self::color(frame, frame.value("color", 5021672.0));
        Self::pack([
            163.0,
            (frame.value("centerX", 50.0) / 100.0),
            (frame.value("centerY", 50.0) / 100.0),
            frame.value("frequency", 7.0),
            frame.value("speed", 2.0),
            frame.value("damping", 1.8),
            frame.value("height", 0.8),
            vector_0[0],
            vector_0[1],
            vector_0[2],
            (frame.value("blend", 75.0) / 100.0),
        ])
    }
}

use crate::Effects;
use aster_effect_api::{Definition, Execution::*};

impl Effects {
    pub fn lookup(id: &str) -> Option<Definition> {
        Some(match id {
            "box-blur" => Definition::new(FusedPixel, &[("radius", 12.0)], Self::box_blur),
            "camera-lens-blur" => {
                Definition::new(FusedPixel, &[("radius", 18.0)], Self::camera_lens_blur)
            }
            "change-to-color" => Definition::new(FusedPixel, &[], Self::change_to_color),
            "leave-color" => Definition::new(FusedPixel, &[], Self::leave_color),
            "extract" => Definition::new(FusedPixel, &[], Self::extract),
            "roughen-edges" => Definition::new(
                FusedPixel,
                &[("border", 12.0), ("scale", 80.0)],
                Self::roughen_edges,
            ),
            "light-burst" => {
                Definition::new(FusedPixel, &[("rayLength", 160.0)], Self::light_burst)
            }
            "radial-shadow" => Definition::new(
                FusedPixel,
                &[("distance", 48.0), ("softness", 18.0)],
                Self::radial_shadow,
            ),
            "brightness-contrast" => Definition::new(FusedPixel, &[], Self::brightness_contrast),
            "exposure" => Definition::new(FusedPixel, &[], Self::exposure),
            "hue-saturation" => Definition::new(FusedPixel, &[], Self::hue_saturation),
            "levels" => Definition::new(FusedPixel, &[], Self::levels),
            "curves" => Definition::new(FusedPixel, &[], Self::curves),
            "vibrance" => Definition::new(FusedPixel, &[], Self::vibrance),
            "tint" => Definition::new(FusedPixel, &[], Self::tint),
            "color-balance" => Definition::new(FusedPixel, &[], Self::color_balance),
            "color-matrix" => Definition::new(FusedPixel, &[], Self::color_matrix),
            "channel-mixer" => Definition::new(FusedPixel, &[], Self::channel_mixer),
            "minimax" => Definition::new(Compute, &[("radius", 2.0)], Self::minimax),
            "printer-lights" => Definition::new(FusedPixel, &[], Self::printer_lights),
            "hue-vs-hue" => Definition::new(FusedPixel, &[], Self::hue_vs_hue),
            "hue-vs-saturation" => Definition::new(FusedPixel, &[], Self::hue_vs_saturation),
            "luma-vs-saturation" => Definition::new(FusedPixel, &[], Self::luma_vs_saturation),
            "shadow-desaturate" => Definition::new(FusedPixel, &[], Self::shadow_desaturate),
            "highlight-tint" => Definition::new(FusedPixel, &[], Self::highlight_tint),
            "filmic-tone-map" => Definition::new(FusedPixel, &[], Self::filmic_tone_map),
            "skin-tone-refine" => Definition::new(FusedPixel, &[], Self::skin_tone_refine),
            "asc-cdl" => Definition::new(FusedPixel, &[], Self::asc_cdl),
            "rgb-lift-gamma-gain" => Definition::new(FusedPixel, &[], Self::rgb_lift_gamma_gain),
            "log-wheels" => Definition::new(FusedPixel, &[], Self::log_wheels),
            "hsl-secondary" => Definition::new(FusedPixel, &[], Self::hsl_secondary),
            "highlight-recovery" => Definition::new(FusedPixel, &[], Self::highlight_recovery),
            "gamut-compressor" => Definition::new(FusedPixel, &[], Self::gamut_compressor),
            "false-color" => Definition::new(FusedPixel, &[], Self::false_color),
            "film-print-density" => Definition::new(FusedPixel, &[], Self::film_print_density),
            "photo-filter" => Definition::new(FusedPixel, &[], Self::photo_filter),
            "selective-color" => Definition::new(FusedPixel, &[], Self::selective_color),
            "shadows-highlights" => Definition::new(FusedPixel, &[], Self::shadows_highlights),
            "gamma-pedestal-gain" => Definition::new(FusedPixel, &[], Self::gamma_pedestal_gain),
            "hdr-compander" => Definition::new(FusedPixel, &[], Self::hdr_compander),
            "broadcast-colors" => Definition::new(FusedPixel, &[], Self::broadcast_colors),
            "white-balance" => Definition::new(FusedPixel, &[], Self::white_balance),
            "color-emboss" => Definition::new(FusedPixel, &[("relief", 2.0)], Self::color_emboss),
            "fill" => Definition::new(FusedPixel, &[], Self::fill),
            "invert" => Definition::new(FusedPixel, &[], Self::invert),
            "threshold" => Definition::new(FusedPixel, &[], Self::threshold),
            "looks-color-lab" => Definition::new(FusedPixel, &[], Self::looks_color_lab),
            "film-emulation" => Definition::new(MultiPass, &[("weave", 0.0)], Self::film_emulation),
            "split-tone" => Definition::new(FusedPixel, &[], Self::split_tone),
            "lut" => Definition {
                uses_lut: true,
                ..Definition::new(FusedPixel, &[], Self::lut)
            },
            "set-channels" => Definition::new(FusedPixel, &[], Self::set_channels),
            "arithmetic" => Definition::new(FusedPixel, &[], Self::arithmetic),
            "alpha-levels" => Definition::new(FusedPixel, &[], Self::alpha_levels),
            "remove-color-matting" => Definition::new(FusedPixel, &[], Self::remove_color_matting),
            "linear-color-key" => Definition::new(FusedPixel, &[], Self::linear_color_key),
            "color-range" => Definition::new(FusedPixel, &[], Self::color_range),
            "matte-choker" => Definition::new(
                MultiPass,
                &[("choke", 4.0), ("softness", 2.0)],
                Self::matte_choker,
            ),
            "keylight" => Definition::new(FusedPixel, &[], Self::keylight),
            "shift-channels" => Definition::new(FusedPixel, &[], Self::shift_channels),
            "channel-combiner" => Definition::new(FusedPixel, &[], Self::channel_combiner),
            "solid-composite" => Definition::new(FusedPixel, &[], Self::solid_composite),
            "premultiply-color" => Definition::new(FusedPixel, &[], Self::premultiply_color),
            "unpremultiply-color" => Definition::new(FusedPixel, &[], Self::unpremultiply_color),
            "alpha-from-luminance" => Definition::new(FusedPixel, &[], Self::alpha_from_luminance),
            "set-matte" => Definition::new(FusedPixel, &[], Self::set_matte),
            "hdr-clamp" => Definition::new(FusedPixel, &[], Self::hdr_clamp),
            "key-cleaner" => Definition::new(FusedPixel, &[("radius", 2.0)], Self::key_cleaner),
            "screen-matte" => Definition::new(
                FusedPixel,
                &[("shrinkGrow", 0.0), ("softness", 1.0)],
                Self::screen_matte,
            ),
            "core-matte" => Definition::new(FusedPixel, &[("radius", 5.0)], Self::core_matte),
            "despot" => Definition::new(FusedPixel, &[("radius", 3.0)], Self::despot),
            "edge-extend" => Definition::new(FusedPixel, &[("radius", 3.0)], Self::edge_extend),
            "edge-color-blend" => {
                Definition::new(FusedPixel, &[("radius", 4.0)], Self::edge_color_blend)
            }
            "spill-killer" => Definition::new(FusedPixel, &[], Self::spill_killer),
            "wire-removal" => Definition::new(
                FusedPixel,
                &[("width", 8.0), ("feather", 4.0), ("sampleOffset", 14.0)],
                Self::wire_removal,
            ),
            "chroma-key" => Definition::new(FusedPixel, &[], Self::chroma_key),
            "luma-key" => Definition::new(FusedPixel, &[], Self::luma_key),
            "spill-suppressor" => Definition::new(FusedPixel, &[], Self::spill_suppressor),
            "outer-glow" => Definition::new(MultiPass, &[("size", 24.0)], Self::outer_glow),
            "inner-glow" => Definition::new(MultiPass, &[("size", 18.0)], Self::inner_glow),
            "alpha-stroke" => Definition::new(MultiPass, &[("size", 6.0)], Self::alpha_stroke),
            "inner-shadow" => Definition::new(
                MultiPass,
                &[("distance", 12.0), ("size", 12.0)],
                Self::inner_shadow,
            ),
            "bevel-emboss-style" => {
                Definition::new(MultiPass, &[("size", 8.0)], Self::bevel_emboss_style)
            }
            "satin" => Definition::new(
                FusedPixel,
                &[("distance", 14.0), ("size", 18.0)],
                Self::satin,
            ),
            "color-overlay" => Definition::new(FusedPixel, &[], Self::color_overlay),
            "gradient-overlay" => Definition::new(FusedPixel, &[], Self::gradient_overlay),
            "refine-hard-matte" => {
                Definition::new(MultiPass, &[("radius", 2.0)], Self::refine_hard_matte)
            }
            "refine-soft-matte" => {
                Definition::new(MultiPass, &[("radius", 4.0)], Self::refine_soft_matte)
            }
            "matte-feather" => Definition::new(MultiPass, &[("radius", 12.0)], Self::matte_feather),
            "matte-cleanup" => Definition::new(MultiPass, &[("radius", 2.0)], Self::matte_cleanup),
            "edge-decontaminate" => {
                Definition::new(MultiPass, &[("radius", 3.0)], Self::edge_decontaminate)
            }
            "light-wrap" => Definition::new(MultiPass, &[("size", 18.0)], Self::light_wrap),
            "alpha-bevel" => Definition::new(MultiPass, &[("size", 5.0)], Self::alpha_bevel),
            "alpha-erode-dilate" => {
                Definition::new(MultiPass, &[("radius", 3.0)], Self::alpha_erode_dilate)
            }
            "block-dissolve" => Definition::new(
                FusedPixel,
                &[("blockWidth", 64.0), ("blockHeight", 36.0)],
                Self::block_dissolve,
            ),
            "iris-wipe" => Definition::new(FusedPixel, &[("feather", 12.0)], Self::iris_wipe),
            "barn-doors" => Definition::new(FusedPixel, &[("feather", 8.0)], Self::barn_doors),
            "gradient-wipe" => {
                Definition::new(FusedPixel, &[("scale", 180.0)], Self::gradient_wipe)
            }
            "burn-film" => Definition::new(
                FusedPixel,
                &[("turbulence", 90.0), ("edgeWidth", 26.0)],
                Self::burn_film,
            ),
            "strobe-light" => Definition::new(FusedPixel, &[], Self::strobe_light),
            "scatter" => Definition::new(
                FusedPixel,
                &[("horizontal", 18.0), ("vertical", 18.0), ("grain", 6.0)],
                Self::scatter,
            ),
            "brush-strokes" => Definition::new(
                FusedPixel,
                &[("length", 26.0), ("grain", 48.0)],
                Self::brush_strokes,
            ),
            "echo" => Definition::new(Temporal, &[], Self::echo),
            "posterize-time" => Definition::new(Temporal, &[], Self::posterize_time),
            "motion-trails" => Definition::new(Temporal, &[], Self::motion_trails),
            "clock-wipe" => Definition::new(FusedPixel, &[], Self::clock_wipe),
            "grid-wipe" => Definition::new(FusedPixel, &[], Self::grid_wipe),
            "jaws" => Definition::new(FusedPixel, &[("feather", 3.0)], Self::jaws),
            "light-wipe" => Definition::new(
                FusedPixel,
                &[("width", 80.0), ("feather", 12.0)],
                Self::light_wipe,
            ),
            "line-sweep" => Definition::new(
                FusedPixel,
                &[("width", 12.0), ("feather", 8.0)],
                Self::line_sweep,
            ),
            "scale-wipe" => Definition::new(FusedPixel, &[("feather", 12.0)], Self::scale_wipe),
            "twister" => Definition::new(
                FusedPixel,
                &[("radius", 640.0), ("feather", 32.0)],
                Self::twister,
            ),
            "card-wipe" => Definition::new(FusedPixel, &[], Self::card_wipe),
            "linear-wipe" => Definition::new(
                FusedPixel,
                &[("feather", 0.0), ("bend", 0.0), ("bendWidth", 1600.0)],
                Self::linear_wipe,
            ),
            "radial-wipe" => Definition::new(FusedPixel, &[], Self::radial_wipe),
            "fractal-noise" => Definition::new(Compute, &[("scale", 180.0)], Self::fractal_noise),
            "four-color-gradient" => Definition::new(FusedPixel, &[], Self::four_color_gradient),
            "checkerboard" => Definition::new(FusedPixel, &[("size", 80.0)], Self::checkerboard),
            "grid" => Definition::new(
                FusedPixel,
                &[("width", 120.0), ("height", 120.0), ("border", 2.0)],
                Self::grid,
            ),
            "ellipse" => Definition::new(
                FusedPixel,
                &[
                    ("width", 480.0),
                    ("height", 280.0),
                    ("thickness", 12.0),
                    ("feather", 2.0),
                ],
                Self::ellipse,
            ),
            "stroke" => Definition::new(
                FusedPixel,
                &[("width", 14.0), ("feather", 3.0)],
                Self::stroke,
            ),
            "vegas" => Definition::new(
                FusedPixel,
                &[("edgeRadius", 2.0), ("segmentLength", 48.0), ("width", 6.0)],
                Self::vegas,
            ),
            "scribble" => Definition::new(
                FusedPixel,
                &[("spacing", 32.0), ("width", 3.0), ("wiggle", 12.0)],
                Self::scribble,
            ),
            "write-on" => Definition::new(
                FusedPixel,
                &[("width", 18.0), ("feather", 4.0)],
                Self::write_on,
            ),
            "eyedropper-fill" => Definition::new(FusedPixel, &[], Self::eyedropper_fill),
            "paint-bucket" => Definition::new(FusedPixel, &[("radius", 720.0)], Self::paint_bucket),
            "offset" => Definition::new(
                FusedPixel,
                &[("shiftX", 0.0), ("shiftY", 0.0)],
                Self::offset,
            ),
            "magnify" => Definition::new(
                FusedPixel,
                &[("size", 280.0), ("feather", 48.0)],
                Self::magnify,
            ),
            "ripple" => Definition::new(
                FusedPixel,
                &[("height", 18.0), ("width", 120.0), ("radius", 600.0)],
                Self::ripple,
            ),
            "corner-pin" => Definition::new(FusedPixel, &[], Self::corner_pin),
            "lens-flare" => Definition::new(FusedPixel, &[("scale", 180.0)], Self::lens_flare),
            "cell-pattern" => {
                Definition::new(FusedPixel, &[("cellSize", 120.0)], Self::cell_pattern)
            }
            "rainfall" => Definition::new(
                FusedPixel,
                &[("speed", 900.0), ("length", 48.0), ("width", 1.5)],
                Self::rainfall,
            ),
            "snowfall" => Definition::new(
                FusedPixel,
                &[
                    ("speed", 140.0),
                    ("wind", 55.0),
                    ("size", 5.0),
                    ("turbulence", 24.0),
                ],
                Self::snowfall,
            ),
            "iris-silk" => Definition {
                color_tracks: &["cool", "warm"],
                ..Definition::new(FusedPixel, &[], Self::iris_silk)
            },
            "multi-stop-gradient" => Definition {
                color_tracks: &["color1", "color2", "color3", "color4", "color5"],
                ..Definition::new(FusedPixel, &[], Self::multi_stop_gradient)
            },
            "ball-action" => Definition::new(
                FusedPixel,
                &[("gridSize", 36.0), ("scatter", 0.0)],
                Self::ball_action,
            ),
            "hex-tile" => Definition::new(FusedPixel, &[("tileSize", 64.0)], Self::hex_tile),
            "beam" => Definition::new(
                FusedPixel,
                &[("thickness", 12.0), ("softness", 8.0)],
                Self::beam,
            ),
            "radio-waves" => Definition::new(
                FusedPixel,
                &[("speed", 120.0), ("width", 4.0)],
                Self::radio_waves,
            ),
            "advanced-lightning" => Definition::new(
                FusedPixel,
                &[("amplitude", 48.0), ("thickness", 2.5), ("glow", 22.0)],
                Self::advanced_lightning,
            ),
            "circle" => Definition::new(
                FusedPixel,
                &[("radius", 240.0), ("thickness", 12.0), ("feather", 2.0)],
                Self::circle,
            ),
            "star-burst" => Definition::new(FusedPixel, &[("radius", 420.0)], Self::star_burst),
            "polar-coordinates" => Definition::new(FusedPixel, &[], Self::polar_coordinates),
            "light-rays" => Definition::new(MultiPass, &[("length", 240.0)], Self::light_rays),
            "spotlight" => Definition::new(FusedPixel, &[], Self::spotlight),
            "light-leak" => Definition::new(FusedPixel, &[], Self::light_leak),
            "anamorphic-flare" => Definition::new(
                FusedPixel,
                &[("length", 640.0), ("width", 6.0)],
                Self::anamorphic_flare,
            ),
            "volumetric-fog" => Definition::new(
                Compute,
                &[("speedX", 18.0), ("speedY", -4.0), ("scale", 280.0)],
                Self::volumetric_fog,
            ),
            "caustics" => Definition::new(Compute, &[("scale", 90.0)], Self::caustics),
            "god-rays" => Definition::new(MultiPass, &[], Self::god_rays),
            "laser" => Definition::new(FusedPixel, &[("core", 2.0), ("glow", 18.0)], Self::laser),
            "particle-world" => Definition::new(Compute, &[], Self::particle_world),
            "bubbles" => Definition::new(
                Compute,
                &[("speed", 85.0), ("size", 14.0), ("wobble", 18.0)],
                Self::bubbles,
            ),
            "drizzle" => Definition::new(
                Compute,
                &[("speed", 120.0), ("radius", 42.0), ("width", 3.0)],
                Self::drizzle,
            ),
            "hair" => Definition::new(
                Compute,
                &[("length", 48.0), ("thickness", 1.5), ("wave", 18.0)],
                Self::hair,
            ),
            "mr-mercury" => Definition::new(
                Compute,
                &[("velocity", 120.0), ("gravity", 80.0), ("blobSize", 54.0)],
                Self::mr_mercury,
            ),
            "particle-systems-ii" => Definition::new(
                Compute,
                &[("velocity", 180.0), ("gravity", 120.0), ("size", 5.0)],
                Self::particle_systems_ii,
            ),
            "pixel-polly" => Definition::new(
                Compute,
                &[("tileSize", 42.0), ("scatter", 360.0), ("gravity", 280.0)],
                Self::pixel_polly,
            ),
            "scatterize" => Definition::new(
                Compute,
                &[("scatterX", 80.0), ("scatterY", 80.0), ("grain", 48.0)],
                Self::scatterize,
            ),
            "wave-world" => Definition::new(Compute, &[], Self::wave_world),
            "channel-blur" => Definition::new(
                MultiPass,
                &[("red", 8.0), ("green", 8.0), ("blue", 8.0), ("alpha", 0.0)],
                Self::channel_blur,
            ),
            "cross-blur" => Definition::new(
                FusedPixel,
                &[("horizontal", 18.0), ("vertical", 18.0)],
                Self::cross_blur,
            ),
            "smart-blur" => Definition::new(MultiPass, &[("radius", 14.0)], Self::smart_blur),
            "vector-blur" => Definition::new(MultiPass, &[("amount", 24.0)], Self::vector_blur),
            "radial-fast-blur" => Definition::new(FusedPixel, &[], Self::radial_fast_blur),
            "high-pass" => Definition::new(MultiPass, &[("radius", 8.0)], Self::high_pass),
            "sharpen-edges" => Definition::new(FusedPixel, &[("radius", 1.5)], Self::sharpen_edges),
            "compound-blur" => {
                Definition::new(MultiPass, &[("maximumRadius", 36.0)], Self::compound_blur)
            }
            "fast-bokeh" => Definition::new(FusedPixel, &[("radius", 40.0)], Self::fast_bokeh),
            "gaussian-blur" => Definition::new(MultiPass, &[("radius", 18.0)], Self::gaussian_blur),
            "kawase-blur" => Definition::new(MultiPass, &[("radius", 24.0)], Self::kawase_blur),
            "directional-blur" => {
                Definition::new(MultiPass, &[("length", 24.0)], Self::directional_blur)
            }
            "radial-blur" => Definition::new(FusedPixel, &[], Self::radial_blur),
            "bilateral-blur" => Definition::new(Compute, &[("radius", 12.0)], Self::bilateral_blur),
            "sharpen" => Definition::new(MultiPass, &[("radius", 1.5)], Self::sharpen),
            "detail-preserving-upscale" => {
                Definition::new(FusedPixel, &[], Self::detail_preserving_upscale)
            }
            "reduce-interlace-flicker" => Definition::new(
                FusedPixel,
                &[("radius", 1.0)],
                Self::reduce_interlace_flicker,
            ),
            "deband" => Definition::new(FusedPixel, &[("radius", 6.0)], Self::deband),
            "denoise" => Definition::new(FusedPixel, &[("radius", 2.0)], Self::denoise),
            "clarity" => Definition::new(FusedPixel, &[("radius", 12.0)], Self::clarity),
            "local-contrast" => {
                Definition::new(FusedPixel, &[("radius", 36.0)], Self::local_contrast)
            }
            "smart-sharpen" => Definition::new(FusedPixel, &[("radius", 1.4)], Self::smart_sharpen),
            "frequency-separation" => {
                Definition::new(FusedPixel, &[("radius", 8.0)], Self::frequency_separation)
            }
            "bezier-warp" => Definition::new(
                FusedPixel,
                &[
                    ("topBend", 0.0),
                    ("bottomBend", 0.0),
                    ("leftBend", 0.0),
                    ("rightBend", 0.0),
                ],
                Self::bezier_warp,
            ),
            "flo-motion" => Definition::new(
                FusedPixel,
                &[("amount1", 80.0), ("amount2", -80.0), ("radius", 260.0)],
                Self::flo_motion,
            ),
            "griddler" => Definition::new(
                FusedPixel,
                &[
                    ("tileWidth", 160.0),
                    ("tileHeight", 160.0),
                    ("offsetX", 0.0),
                    ("offsetY", 0.0),
                ],
                Self::griddler,
            ),
            "power-pin" => Definition::new(FusedPixel, &[], Self::power_pin),
            "ripple-pulse" => Definition::new(
                FusedPixel,
                &[("radius", 280.0), ("waveWidth", 80.0), ("amplitude", 28.0)],
                Self::ripple_pulse,
            ),
            "slant" => Definition::new(FusedPixel, &[], Self::slant),
            "smear" => Definition::new(
                FusedPixel,
                &[("radius", 180.0), ("feather", 60.0)],
                Self::smear,
            ),
            "split" => Definition::new(
                FusedPixel,
                &[("distance", 80.0), ("feather", 12.0)],
                Self::split,
            ),
            "displacement-map" => Definition::new(
                FusedPixel,
                &[("horizontal", 25.0), ("vertical", 25.0)],
                Self::displacement_map,
            ),
            "turbulent-displace" => Definition::new(
                Compute,
                &[("amount", 50.0), ("size", 100.0)],
                Self::turbulent_displace,
            ),
            "wave-warp" => Definition::new(
                FusedPixel,
                &[("height", 24.0), ("width", 320.0)],
                Self::wave_warp,
            ),
            "twirl" => Definition::new(FusedPixel, &[("radius", 280.0)], Self::twirl),
            "bulge" => Definition::new(FusedPixel, &[("radius", 300.0)], Self::bulge),
            "chromatic" => Definition::new(FusedPixel, &[("amount", 6.0)], Self::chromatic),
            "transform" => Definition::new(
                FusedPixel,
                &[("positionX", 0.0), ("positionY", 0.0)],
                Self::transform,
            ),
            "crop" => Definition::new(FusedPixel, &[("feather", 0.0)], Self::crop),
            "letterbox" => Definition::new(FusedPixel, &[("feather", 0.0)], Self::letterbox),
            "edge-feather" => Definition::new(FusedPixel, &[("width", 72.0)], Self::edge_feather),
            "overscan" => Definition::new(FusedPixel, &[], Self::overscan),
            "vr-rotate-sphere" => Definition::new(FusedPixel, &[], Self::vr_rotate_sphere),
            "vr-plane-to-sphere" => Definition::new(FusedPixel, &[], Self::vr_plane_to_sphere),
            "vr-chromatic-aberrations" => {
                Definition::new(FusedPixel, &[], Self::vr_chromatic_aberrations)
            }
            "vr-digital-glitch" => Definition::new(
                FusedPixel,
                &[("amount", 32.0), ("bandSize", 48.0), ("colorSplit", 6.0)],
                Self::vr_digital_glitch,
            ),
            "vr-color-gradients" => Definition::new(FusedPixel, &[], Self::vr_color_gradients),
            "vr-glow" => Definition::new(FusedPixel, &[("radius", 18.0)], Self::vr_glow),
            "vr-blur" => Definition::new(
                FusedPixel,
                &[("horizontal", 12.0), ("vertical", 8.0)],
                Self::vr_blur,
            ),
            "vr-fractal-noise" => Definition::new(FusedPixel, &[], Self::vr_fractal_noise),
            "spherize" => Definition::new(FusedPixel, &[("radius", 320.0)], Self::spherize),
            "optics-compensation" => Definition::new(FusedPixel, &[], Self::optics_compensation),
            "bend-it" => Definition::new(FusedPixel, &[("bend", 120.0)], Self::bend_it),
            "cylinder" => Definition::new(FusedPixel, &[("radius", 480.0)], Self::cylinder),
            "sphere" => Definition::new(FusedPixel, &[("radius", 420.0)], Self::sphere),
            "mesh-warp" => Definition::new(
                FusedPixel,
                &[("horizontal", 32.0), ("vertical", 32.0)],
                Self::mesh_warp,
            ),
            "warp" => Definition::new(FusedPixel, &[], Self::warp),
            "page-turn" => Definition::new(FusedPixel, &[("radius", 90.0)], Self::page_turn),
            "glow" => Definition::new(MultiPass, &[("radius", 42.0)], Self::glow),
            "bloom" => Definition::new(MultiPass, &[("radius", 96.0)], Self::bloom),
            "find-edges" => Definition::new(FusedPixel, &[], Self::find_edges),
            "mosaic" => Definition::new(FusedPixel, &[], Self::mosaic),
            "posterize" => Definition::new(FusedPixel, &[], Self::posterize),
            "emboss" => Definition::new(FusedPixel, &[], Self::emboss),
            "add-grain" => Definition::new(FusedPixel, &[("size", 1.4)], Self::add_grain),
            "dust-scratches" => {
                Definition::new(MultiPass, &[("radius", 3.0)], Self::dust_scratches)
            }
            "median" => Definition::new(MultiPass, &[("radius", 2.0)], Self::median),
            "noise-alpha" => Definition::new(FusedPixel, &[("size", 1.0)], Self::noise_alpha),
            "noise-hls" => Definition::new(FusedPixel, &[("size", 1.0)], Self::noise_hls),
            "noise-hls-auto" => Definition::new(FusedPixel, &[("size", 1.0)], Self::noise_hls_auto),
            "remove-grain" => Definition::new(MultiPass, &[("radius", 2.5)], Self::remove_grain),
            "turbulent-noise" => {
                Definition::new(Compute, &[("scale", 180.0)], Self::turbulent_noise)
            }
            "noise" => Definition::new(FusedPixel, &[], Self::noise),
            "mirror" => Definition::new(FusedPixel, &[], Self::mirror),
            "motion-tile" => Definition::new(FusedPixel, &[], Self::motion_tile),
            "venetian-blinds" => Definition::new(
                FusedPixel,
                &[("width", 80.0), ("feather", 4.0)],
                Self::venetian_blinds,
            ),
            "gradient-ramp" => Definition::new(FusedPixel, &[], Self::gradient_ramp),
            "drop-shadow" => Definition::new(
                FusedPixel,
                &[("distance", 24.0), ("softness", 18.0)],
                Self::drop_shadow,
            ),
            "tritone" => Definition::new(FusedPixel, &[], Self::tritone),
            "lens-distortion" => Definition::new(FusedPixel, &[], Self::lens_distortion),
            "black-white" => Definition::new(FusedPixel, &[], Self::black_white),
            "colorama" => Definition::new(FusedPixel, &[], Self::colorama),
            "light-sweep" => Definition::new(FusedPixel, &[("width", 120.0)], Self::light_sweep),
            "kaleidoscope" => Definition::new(FusedPixel, &[], Self::kaleidoscope),
            "bevel-alpha" => Definition::new(FusedPixel, &[("relief", 4.0)], Self::bevel_alpha),
            "glass" => Definition::new(
                FusedPixel,
                &[("softness", 2.0), ("displacement", 12.0)],
                Self::glass,
            ),
            "cartoon" => Definition::new(FusedPixel, &[], Self::cartoon),
            "solarize" => Definition::new(FusedPixel, &[], Self::solarize),
            "simple-choker" => Definition::new(
                FusedPixel,
                &[("choke", 2.0), ("softness", 1.0)],
                Self::simple_choker,
            ),
            "zebra-overlay" => {
                Definition::new(FusedPixel, &[("spacing", 16.0)], Self::zebra_overlay)
            }
            "gamut-warning" => Definition::new(FusedPixel, &[], Self::gamut_warning),
            "focus-peaking" => Definition::new(FusedPixel, &[("radius", 1.5)], Self::focus_peaking),
            "alpha-boundary" => {
                Definition::new(FusedPixel, &[("radius", 2.0)], Self::alpha_boundary)
            }
            "scanlines" => Definition::new(
                FusedPixel,
                &[("spacing", 4.0), ("width", 1.0)],
                Self::scanlines,
            ),
            "tape-dropout" => Definition::new(
                FusedPixel,
                &[("length", 420.0), ("height", 3.0)],
                Self::tape_dropout,
            ),
            "head-switching" => {
                Definition::new(FusedPixel, &[("amount", 72.0)], Self::head_switching)
            }
            "compression-blocks" => {
                Definition::new(FusedPixel, &[("blockSize", 16.0)], Self::compression_blocks)
            }
            "film-damage" => Definition::new(FusedPixel, &[], Self::film_damage),
            "gate-weave" => Definition::new(
                FusedPixel,
                &[("horizontal", 4.0), ("vertical", 3.0)],
                Self::gate_weave,
            ),
            "rgb-phosphor" => Definition::new(
                FusedPixel,
                &[("pitch", 3.0), ("colorBleed", 1.5)],
                Self::rgb_phosphor,
            ),
            "pixel-sort" => Definition::new(FusedPixel, &[("length", 72.0)], Self::pixel_sort),
            "color-halftone" => {
                Definition::new(FusedPixel, &[("radius", 8.0)], Self::color_halftone)
            }
            "glowing-edges" => Definition::new(MultiPass, &[("width", 1.5)], Self::glowing_edges),
            "texturize" => Definition::new(FusedPixel, &[("scale", 64.0)], Self::texturize),
            "tiles" => Definition::new(FusedPixel, &[], Self::tiles),
            "cc-threshold" => Definition::new(FusedPixel, &[], Self::cc_threshold),
            "cc-toner" => Definition::new(FusedPixel, &[], Self::cc_toner),
            "cc-plastic" => Definition::new(MultiPass, &[("softness", 3.0)], Self::cc_plastic),
            "cc-blobbylize" => {
                Definition::new(MultiPass, &[("softness", 18.0)], Self::cc_blobbylize)
            }
            _ => return None,
        })
    }
}

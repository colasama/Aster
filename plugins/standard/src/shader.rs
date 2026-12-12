use crate::Effects;
use std::collections::BTreeMap;

impl Effects {
    pub const MANIFEST: &str = include_str!("../shaders/manifest.json");

    pub fn shader_sources(display: &str) -> BTreeMap<String, String> {
        macro_rules! sources {
            ($($path:literal),+ $(,)?) => {
                BTreeMap::from([
                    ("color/srgb-display.wgsl".to_owned(),display.to_owned()),
                    $(($path.to_owned(),include_str!(concat!("../shaders/",$path)).to_owned())),+
                ])
            };
        }
        sources!(
            "line-break.wgsl",
            "layout-and-functions.wgsl",
            "layer-style-functions.wgsl",
            "color-and-lut-functions.wgsl",
            "iris-silk.wgsl",
            "bokeh-functions.wgsl",
            "fragment-and-base-warp.wgsl",
            "warp-cases.wgsl",
            "advanced-transition-warp-cases.wgsl",
            "simulation-warp-cases.wgsl",
            "advanced-stylize-warp-cases.wgsl",
            "advanced-distort-warp-cases.wgsl",
            "immersive-video-warp-cases.wgsl",
            "retro-media-warp-cases.wgsl",
            "framing-warp-cases.wgsl",
            "base-sampling-and-color.wgsl",
            "base-lut-and-optical.wgsl",
            "generators-stylize.wgsl",
            "color.wgsl",
            "optical-film.wgsl",
            "channel-keying.wgsl",
            "blur-perspective.wgsl",
            "layer-style-pixel-cases.wgsl",
            "keying-cleanup-pixel-cases.wgsl",
            "immersive-video-pixel-cases.wgsl",
            "lighting-pixel-cases.wgsl",
            "matte-refine-pixel-cases.wgsl",
            "noise-grain-pixel-cases.wgsl",
            "professional-color-pixel-cases.wgsl",
            "qc-overlay-pixel-cases.wgsl",
            "retro-media-pixel-cases.wgsl",
            "channel-utility-pixel-cases.wgsl",
            "color-pipeline-pixel-cases.wgsl",
            "draw-generator-pixel-cases.wgsl",
            "framing-pixel-cases.wgsl",
            "detail-processing-pixel-cases.wgsl",
            "advanced-transition-pixel-cases.wgsl",
            "simulation-pixel-cases.wgsl",
            "advanced-stylize-pixel-cases.wgsl",
            "bokeh-pixel-cases.wgsl",
            "finish.wgsl",
        )
    }
}

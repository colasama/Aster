use std::{
    collections::BTreeMap,
    sync::{Arc, OnceLock},
};

use crate::{ShaderCatalog, ShaderError};

impl ShaderCatalog {
    /// Only checked-in sources share a validated catalog. External manifests and
    /// plugin shaders still pass through their own admission on every load.
    pub fn embedded() -> Result<Self, ShaderError> {
        static CATALOG: OnceLock<ShaderCatalog> = OnceLock::new();
        if let Some(catalog) = CATALOG.get() {
            return Ok(catalog.clone());
        }
        let mut programs = Self::validate_programs(
            include_str!("../../../shaders/manifest.json"),
            Self::embedded_sources(),
        )?;
        let srgb = programs
            .get("srgb-display")
            .ok_or_else(|| ShaderError::UnknownProgram("srgb-display".into()))?;
        let effects = Self::validate_programs(
            aster_effects::Effects::MANIFEST,
            aster_effects::Effects::shader_sources(&srgb.source),
        )?;
        for (id, program) in effects {
            if programs.insert(id.clone(), program).is_some() {
                return Err(ShaderError::Manifest(format!(
                    "Duplicate shader program {id}"
                )));
            }
        }
        Ok(CATALOG
            .get_or_init(|| Self {
                programs: Arc::new(programs),
            })
            .clone())
    }

    pub(crate) fn embedded_sources() -> BTreeMap<String, String> {
        [
            (
                "effects/anti-aliasing.wgsl",
                include_str!("../../../shaders/effects/anti-aliasing.wgsl"),
            ),
            (
                "effects/blur-downsample.wgsl",
                include_str!("../../../shaders/effects/blur-downsample.wgsl"),
            ),
            (
                "effects/brightpass-downsample.wgsl",
                include_str!("../../../shaders/effects/brightpass-downsample.wgsl"),
            ),
            (
                "effects/native-pyramid-seed.wgsl",
                include_str!("../../../shaders/effects/native-pyramid-seed.wgsl"),
            ),
            (
                "effects/depth-effects-layout.wgsl",
                include_str!("../../../shaders/effects/depth-effects-layout.wgsl"),
            ),
            (
                "effects/depth-effects-functions.wgsl",
                include_str!("../../../shaders/effects/depth-effects-functions.wgsl"),
            ),
            (
                "effects/surface-post-effects-layout.wgsl",
                include_str!("../../../shaders/effects/surface-post-effects-layout.wgsl"),
            ),
            (
                "effects/surface-post-effects-functions.wgsl",
                include_str!("../../../shaders/effects/surface-post-effects-functions.wgsl"),
            ),
            (
                "compositing/layer-composite.wgsl",
                include_str!("../../../shaders/compositing/layer-composite.wgsl"),
            ),
            (
                "compositing/precomposition-surface.wgsl",
                include_str!("../../../shaders/compositing/precomposition-surface.wgsl"),
            ),
            (
                "compositing/motion-blur.wgsl",
                include_str!("../../../shaders/compositing/motion-blur.wgsl"),
            ),
            (
                "scene/shape-layout-prefix.wgsl",
                include_str!("../../../shaders/scene/shape-layout-prefix.wgsl"),
            ),
            (
                "scene/shape-layout-suffix.wgsl",
                include_str!("../../../shaders/scene/shape-layout-suffix.wgsl"),
            ),
            (
                "scene/shape-surface.wgsl",
                include_str!("../../../shaders/scene/shape-surface.wgsl"),
            ),
            (
                "scene/shape-lighting.wgsl",
                include_str!("../../../shaders/scene/shape-lighting.wgsl"),
            ),
            (
                "scene/shape-additional-lights.wgsl",
                include_str!("../../../shaders/scene/shape-additional-lights.wgsl"),
            ),
            (
                "scene/shape-finish.wgsl",
                include_str!("../../../shaders/scene/shape-finish.wgsl"),
            ),
            (
                "scene/material-bindings.wgsl",
                include_str!("../../../shaders/scene/material-bindings.wgsl"),
            ),
            (
                "scene/material-normal.wgsl",
                include_str!("../../../shaders/scene/material-normal.wgsl"),
            ),
            (
                "scene/shape-normal.wgsl",
                include_str!("../../../shaders/scene/shape-normal.wgsl"),
            ),
            (
                "scene/material-environment.wgsl",
                include_str!("../../../shaders/scene/material-environment.wgsl"),
            ),
            (
                "scene/shadow.wgsl",
                include_str!("../../../shaders/scene/shadow.wgsl"),
            ),
            (
                "scene/image.wgsl",
                include_str!("../../../shaders/scene/image.wgsl"),
            ),
            (
                "scene/texture-composite.wgsl",
                include_str!("../../../shaders/scene/texture-composite.wgsl"),
            ),
            (
                "auxiliary/surface.wgsl",
                include_str!("../../../shaders/auxiliary/surface.wgsl"),
            ),
            (
                "color/srgb-display.wgsl",
                include_str!("../../../shaders/color/srgb-display.wgsl"),
            ),
            (
                "diagnostics/float-buffer-visualization.wgsl",
                include_str!("../../../shaders/diagnostics/float-buffer-visualization.wgsl"),
            ),
            (
                "diagnostics/uint-buffer-visualization.wgsl",
                include_str!("../../../shaders/diagnostics/uint-buffer-visualization.wgsl"),
            ),
        ]
        .into_iter()
        .map(|(path, source)| (path.to_owned(), source.to_owned()))
        .chain(Self::embedded_runtime_sources())
        .collect()
    }
}

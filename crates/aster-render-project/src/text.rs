use std::sync::Arc;

use aster_eval::{TextExposurePlan, TextLayouts};
use aster_render_ir::ResourceHash;
use aster_renderer::{GlyphTextConfig, GlyphTextPlan, NativeGlyphInput};
use aster_text::{
    FontCatalog, FontCatalogConfig, FontDiscoveryConfig, FontFaceId, FontSelection,
    GlyphGeneration, GlyphGenerationConfig, GlyphGenerations, GlyphRasterConfig, GlyphRasterizer,
    TextLayout, TextLayoutResult, TextShapeConfig, TextShaper,
};
use serde::Serialize;

use crate::{
    NativeProjectDocument, ProjectRenderError, ProjectTextPaint, text_fonts::ProjectTextFonts,
    text_preparation::TextPaintPreparation, text_style::ProjectTextStyle,
};

#[derive(Clone, Debug, serde::Deserialize, Serialize)]
pub struct ProjectTextRequest {
    pub composition: String,
    pub layer: String,
    pub source_time: f64,
    pub resolution_scale: f64,
    pub maximum_dimension: u32,
    pub locale: String,
    /// A shared temporal-sample union, when supplied by the native exposure planner.
    pub bounds: Option<[f64; 4]>,
}

#[derive(Clone, Debug, Serialize)]
pub struct TextCapability {
    pub project_sha256: String,
    pub request: ProjectTextRequest,
    pub stage: String,
    pub reason: String,
    pub fonts: Vec<TextFontEvidence>,
}

#[derive(Clone, Debug, Serialize, serde::Deserialize, PartialEq)]
pub struct TextFontEvidence {
    pub family: String,
    pub face: FontFaceId,
    pub variations: Vec<([u8; 4], f32)>,
}

impl From<&FontSelection> for TextFontEvidence {
    fn from(selection: &FontSelection) -> Self {
        Self {
            family: selection.family.clone(),
            face: selection.face,
            variations: selection
                .variations
                .iter()
                .map(|(tag, value)| (*tag, *value))
                .collect(),
        }
    }
}

/// Owns the immutable atlas lease; no full-layer CPU raster is produced.
pub struct PreparedProjectText {
    pub project_sha256: String,
    pub request: ProjectTextRequest,
    pub fonts: Vec<FontSelection>,
    pub bounds: [f64; 4],
    pub layout: TextLayoutResult,
    pub paints: Vec<ProjectTextPaint>,
    pub atlas: Arc<GlyphGeneration>,
    pub plan: GlyphTextPlan,
}

impl PreparedProjectText {
    pub fn into_input(
        self,
        frame: ResourceHash,
        budget: u64,
    ) -> Result<NativeGlyphInput, ProjectRenderError> {
        Ok(NativeGlyphInput::new(
            frame,
            self.atlas,
            self.plan,
            GlyphTextConfig::default(),
            budget,
        )?)
    }
}

pub struct NativeProjectText {
    pub(crate) project_sha256: String,
    fonts: ProjectTextFonts,
    layout: TextLayout,
    shaper: TextShaper,
    raster: GlyphRasterizer,
    generations: GlyphGenerations,
    pub(crate) static_recipes:
        std::collections::BTreeMap<[u8; 32], crate::text_routing::TextRecipe>,
}

impl NativeProjectText {
    pub fn new(
        document: &NativeProjectDocument,
        platform: FontCatalog,
    ) -> Result<Self, ProjectRenderError> {
        let config = TextShapeConfig {
            use_missing_glyph: true,
            ..Default::default()
        };
        Ok(Self {
            project_sha256: document.runtime_sha256.clone(),
            static_recipes: Default::default(),
            fonts: ProjectTextFonts::new(document, platform)?,
            layout: TextLayout::new(config.clone())?,
            shaper: TextShaper::new(config)?,
            raster: GlyphRasterizer::new(GlyphRasterConfig::default())?,
            generations: GlyphGenerations::new(GlyphGenerationConfig {
                max_glyph_generations: 64,
                ..Default::default()
            })?,
        })
    }

    pub fn discover_platform(
        document: &NativeProjectDocument,
        discovery: &FontDiscoveryConfig,
        config: FontCatalogConfig,
    ) -> Result<FontCatalog, ProjectRenderError> {
        ProjectTextFonts::discover(document, discovery, config)
    }

    /// Glyphs and atlas leases are keyed by font content, variation, raster parameters and pixels.
    /// Project-bound font resolution and selectors must be rebuilt on a snapshot change.
    pub fn reuse_glyph_cache(&mut self, previous: Self) {
        self.raster = previous.raster;
        self.generations = previous.generations;
    }

    pub fn freeze(
        &mut self,
        document: &NativeProjectDocument,
        locale: &str,
    ) -> Result<(), ProjectRenderError> {
        if document.runtime_sha256 != self.project_sha256 {
            return Err(ProjectRenderError::Invalid(
                "text project revision differs".into(),
            ));
        }
        self.fonts.freeze(document, locale)
    }

    pub fn layer_layout(
        &mut self,
        document: &NativeProjectDocument,
        composition: &str,
        layer: &str,
        locale: &str,
    ) -> Result<TextLayoutResult, ProjectRenderError> {
        if document.runtime_sha256 != self.project_sha256 {
            return Err(ProjectRenderError::Invalid(
                "text project revision differs".into(),
            ));
        }
        self.layout_layer(document.scene.layer(composition, layer)?, locale)
    }

    pub(crate) fn layout_layer(
        &mut self,
        layer: &aster_types::editor::Layer,
        locale: &str,
    ) -> Result<TextLayoutResult, ProjectRenderError> {
        let style = ProjectTextStyle::from_layer(layer)?;
        let chain = self.fonts.resolve(&style, locale)?;
        Ok(self
            .layout
            .evaluate(&style.layout(locale, 1.), &chain.fonts)?)
    }

    pub fn layouts(
        &mut self,
        document: &NativeProjectDocument,
        locale: &str,
    ) -> Result<TextLayouts, ProjectRenderError> {
        let mut layouts = TextLayouts::new();
        for (composition, layer) in document.scene.motion_text_layers() {
            let layout = self.layer_layout(document, composition, &layer.id, locale)?;
            let units = crate::text_units::NativeTextUnits::layout(&layout)?;
            layouts
                .entry(composition.to_owned())
                .or_default()
                .insert(layer.id.clone(), units);
        }
        Ok(layouts)
    }

    pub fn prepare(
        &mut self,
        document: &NativeProjectDocument,
        request: ProjectTextRequest,
    ) -> Result<PreparedProjectText, ProjectRenderError> {
        self.prepare_samples(document, request, None, u64::MAX)
    }

    pub(crate) fn prepare_samples(
        &mut self,
        document: &NativeProjectDocument,
        request: ProjectTextRequest,
        exposure: Option<&TextExposurePlan>,
        maximum_pixels: u64,
    ) -> Result<PreparedProjectText, ProjectRenderError> {
        if document.runtime_sha256 != self.project_sha256
            || !request.source_time.is_finite()
            || !(1.0..=8.0).contains(&request.resolution_scale)
            || request.maximum_dimension == 0
            || request.maximum_dimension > 16384
            || request.locale.is_empty()
            || request.locale.len() > 64
            || !request.locale.is_ascii()
        {
            return Err(ProjectRenderError::Invalid(
                "text project revision or request bounds".into(),
            ));
        }
        let style = ProjectTextStyle::from_layer(
            document.scene.layer(&request.composition, &request.layer)?,
        )?;
        let chain = self.fonts.resolve(&style, &request.locale)?;
        let track = document
            .scene
            .text_animator(&request.composition, &request.layer)?
            .filter(|_| style.animated);
        let measured = self
            .layout
            .evaluate(&style.layout(&request.locale, 1.), &chain.fonts)?;
        let prepared = TextPaintPreparation::evaluate(
            &style,
            &request,
            (track, exposure),
            &chain.fonts,
            &measured,
            &self.shaper,
            maximum_pixels,
        )?;
        let (atlas, plan) = crate::text_raster::TextRasterPreparation::rasterize(
            &prepared,
            &chain.fonts,
            style.font_size,
            &mut self.raster,
            &mut self.generations,
        )?;
        Ok(PreparedProjectText {
            project_sha256: self.project_sha256.clone(),
            request,
            fonts: chain.selections.clone(),
            bounds: prepared.bounds,
            layout: measured,
            paints: prepared.paints,
            atlas,
            plan,
        })
    }
}

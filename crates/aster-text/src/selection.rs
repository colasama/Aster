use std::collections::BTreeMap;

use crate::{FontCatalog, FontCatalogError, FontFaceId, FontFaceMetadata, FontStyle};

#[derive(Clone, Debug)]
pub struct FontRequest {
    /// Ordered, already-parsed family names; generic aliases are resolved by the caller.
    pub families: Vec<String>,
    pub weight: f32,
    pub width_percent: f32,
    pub style: FontStyle,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FontSelection {
    pub face: FontFaceId,
    pub family: String,
    pub weight: f32,
    pub width_percent: f32,
    pub style: FontStyle,
    pub variations: BTreeMap<[u8; 4], f32>,
}

impl FontCatalog {
    /// Selects a physical face without synthesizing glyphs or claiming script/layout support.
    pub fn select(&self, request: &FontRequest) -> Result<Option<FontSelection>, FontCatalogError> {
        if !request.is_valid_for(self) {
            return Err(FontCatalogError::Invalid(
                "font selection request is invalid",
            ));
        }
        for family in &request.families {
            if let Some(selection) = self.select_family(family, request)? {
                return Ok(Some(selection));
            }
        }
        Ok(None)
    }

    pub(crate) fn select_family(
        &self,
        family: &str,
        request: &FontRequest,
    ) -> Result<Option<FontSelection>, FontCatalogError> {
        let key = FontFaceMetadata::family_key(family, self.config.max_name_chars)?;
        Ok(self
            .faces
            .values()
            .filter(|face| face.families.contains_key(&key))
            .map(|face| FontSelection::for_face(face, family, request))
            .min_by_key(|selection| selection.rank(request)))
    }
}

impl FontRequest {
    pub(crate) fn is_valid_for(&self, catalog: &FontCatalog) -> bool {
        (1.0..=1000.0).contains(&self.weight)
            && self.width_percent.is_finite()
            && self.width_percent > 0.0
            && self.families.len() <= catalog.config.max_name_records
    }

    pub(crate) fn weight_rank(&self, candidate: f32) -> (u8, u32) {
        let weight_side = if (400.0..=500.0).contains(&self.weight) {
            if candidate >= self.weight && candidate <= 500.0 {
                0
            } else if candidate < self.weight {
                1
            } else {
                2
            }
        } else {
            u8::from(if self.weight < 400.0 {
                candidate > self.weight
            } else {
                candidate < self.weight
            })
        };
        (weight_side, (candidate - self.weight).abs().to_bits())
    }
}

impl FontSelection {
    pub(crate) fn for_face(face: &FontFaceMetadata, family: &str, request: &FontRequest) -> Self {
        let mut variations: BTreeMap<_, _> = face
            .axes
            .values()
            .map(|axis| (axis.tag, axis.default))
            .collect();
        let mut weight = face.weight;
        let mut width_percent = face.width_percent;
        for (tag, requested, value) in [
            (*b"wght", request.weight, &mut weight),
            (*b"wdth", request.width_percent, &mut width_percent),
        ] {
            if let Some(axis) = face.axes.get(&tag) {
                *value = requested.clamp(axis.minimum, axis.maximum);
                variations.insert(tag, *value);
            }
        }
        let mut style = face.style;
        if request.style != FontStyle::Normal && style == FontStyle::Normal {
            if let Some(axis) = face
                .axes
                .get(b"ital")
                .filter(|axis| axis.maximum >= 1.0 && axis.minimum <= 1.0)
            {
                variations.insert(axis.tag, 1.0);
                style = FontStyle::Italic;
            } else if let Some(axis) = face.axes.get(b"slnt").filter(|axis| axis.minimum < 0.0) {
                variations.insert(axis.tag, (-14.0_f32).clamp(axis.minimum, axis.maximum));
                style = FontStyle::Oblique;
            }
        }
        Self {
            face: face.id,
            family: family.to_owned(),
            weight,
            width_percent,
            style,
            variations,
        }
    }

    pub(crate) fn rank(&self, request: &FontRequest) -> (u8, u32, u8, (u8, u32), FontFaceId) {
        let width_side = u8::from(if request.width_percent <= 100.0 {
            self.width_percent > request.width_percent
        } else {
            self.width_percent < request.width_percent
        });
        let style = if self.style == request.style {
            0
        } else if self.style == FontStyle::Normal
            || (request.style == FontStyle::Normal && self.style == FontStyle::Italic)
        {
            2
        } else {
            1
        };
        (
            width_side,
            (self.width_percent - request.width_percent).abs().to_bits(),
            style,
            request.weight_rank(self.weight),
            self.face,
        )
    }
}

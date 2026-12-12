use std::collections::BTreeMap;

use naga::{AddressSpace, ImageClass, ImageDimension, ScalarKind, TypeInner};

use crate::{ShaderCatalog, ShaderError};

#[test]
fn text_and_diagnostics_preserve_texture_and_uniform_contracts() -> Result<(), ShaderError> {
    let catalog = ShaderCatalog::embedded()?;
    for id in [
        "text-motion-blur-raster",
        "diagnostic-scene",
        "diagnostic-float",
        "diagnostic-uint",
    ] {
        let program = catalog.program(id)?;
        let module =
            naga::front::wgsl::parse_str(&program.source).map_err(|error| ShaderError::Parse {
                program: id.to_owned(),
                diagnostic: error.emit_to_string(&program.source),
            })?;
        let text = id == "text-motion-blur-raster";
        let variables = module
            .global_variables
            .iter()
            .map(|(_, variable)| {
                let binding = variable.binding.as_ref().ok_or_else(|| {
                    ShaderError::Manifest(format!("{id} has an unbound resource"))
                })?;
                assert_eq!(binding.group, 0);
                Ok((binding.binding, variable))
            })
            .collect::<Result<BTreeMap<_, _>, ShaderError>>()?;
        assert_eq!(variables.len(), if text { 3 } else { 2 });
        let source = variables
            .get(&0)
            .ok_or_else(|| ShaderError::Manifest(format!("{id} texture is absent")))?;
        assert_eq!(source.space, AddressSpace::Handle);
        let expected_kind = if id == "diagnostic-uint" {
            ScalarKind::Uint
        } else {
            ScalarKind::Float
        };
        assert!(matches!(module.types[source.ty].inner, TypeInner::Image {
            dim: ImageDimension::D2, arrayed: false, class: ImageClass::Sampled { kind, multi: false }
        } if kind == expected_kind));
        let uniform = variables
            .get(&if text { 2 } else { 1 })
            .ok_or_else(|| ShaderError::Manifest(format!("{id} uniform is absent")))?;
        assert_eq!(uniform.space, AddressSpace::Uniform);
        assert!(matches!(
            module.types[uniform.ty].inner,
            TypeInner::Struct { span: 16, .. }
        ));
        if text {
            let sampler = variables
                .get(&1)
                .ok_or_else(|| ShaderError::Manifest("Text sampler is absent".to_owned()))?;
            assert_eq!(sampler.space, AddressSpace::Handle);
            assert!(matches!(
                module.types[sampler.ty].inner,
                TypeInner::Sampler { comparison: false }
            ));
        }
    }
    Ok(())
}

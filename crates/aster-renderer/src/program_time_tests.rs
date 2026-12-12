use std::collections::BTreeSet;

use aster_effects::Opcode;

#[test]
fn static_cache_time_dependencies_match_the_shared_shader() -> Result<(), Box<dyn std::error::Error>>
{
    let catalog = aster_shaders::ShaderCatalog::embedded()?;
    let source = &catalog.program("post-process")?.source;
    let mut consumers = BTreeSet::new();
    for case in source.split("case ").skip(1) {
        let start = case.find('{').ok_or("case body absent")?;
        let mut depth = 0;
        let mut end = start;
        for (index, character) in case.char_indices().skip(start) {
            if character == '{' {
                depth += 1;
            }
            if character == '}' {
                depth -= 1;
            }
            if depth == 0 {
                end = index;
                break;
            }
        }
        if case[start..end].contains("time") {
            consumers.insert(
                case.split('u')
                    .next()
                    .ok_or("opcode absent")?
                    .parse::<u32>()?,
            );
        }
    }
    assert_eq!(
        consumers,
        (1..=269)
            .filter(|code| Opcode::depends_on_time(*code as f32))
            .collect()
    );
    // Helpers may read resolution, but cannot bypass the audited local time variable.
    let uniform_reads = source
        .lines()
        .filter(|line| line.contains("settings.resolution_time_exposure"))
        .map(str::trim)
        .collect::<BTreeSet<_>>();
    assert_eq!(
        uniform_reads,
        BTreeSet::from([
            "let pixel = vec2f(1.0) / settings.resolution_time_exposure.xy;",
            "let offset = vec2f(max(radius, 0.35)) / settings.resolution_time_exposure.xy;",
            "let resolution = settings.resolution_time_exposure.xy;",
            "let time = settings.resolution_time_exposure.z;",
            "let exposure = settings.resolution_time_exposure.w;",
        ])
    );
    for unknown in [0.0, 270.0, 2.5, f32::NAN, f32::INFINITY] {
        assert!(Opcode::depends_on_time(unknown));
    }
    Ok(())
}

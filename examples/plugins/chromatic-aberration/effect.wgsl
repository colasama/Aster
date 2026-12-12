struct AsterEffectUniforms {
    resolution: vec2f,
    time: f32,
    parameter_count: u32,
    parameters: array<vec4f, 16>,
}

@group(0) @binding(0) var aster_source: texture_2d<f32>;
@group(0) @binding(1) var aster_sampler: sampler;
@group(0) @binding(2) var<uniform> aster: AsterEffectUniforms;

@fragment
fn aster_effect(@location(0) uv: vec2f) -> @location(0) vec4f {
    let amount = aster.parameters[0].x;
    let center = textureSample(aster_source, aster_sampler, uv);
    if amount == 0.0 { return center; }
    let angle = aster.parameters[1].x;
    let direction = vec2f(cos(angle), sin(angle));
    let offset = direction * amount / max(aster.resolution, vec2f(1.0));
    let red = textureSample(aster_source, aster_sampler, uv + offset);
    let blue = textureSample(aster_source, aster_sampler, uv - offset);
    // Shift straight channels, then premultiply by the unshifted coverage.
    let channels = vec2f(red.r, blue.b) * center.a / max(vec2f(red.a, blue.a), vec2f(0.00001));
    return vec4f(channels.x, center.g, channels.y, center.a);
}

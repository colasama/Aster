struct AsterEffectUniforms {
    resolution: vec2f,
    time: f32,
    parameter_count: u32,
    parameters: array<vec4f, 16>,
}

@group(0) @binding(0) var aster_source: texture_2d<f32>;
@group(0) @binding(1) var aster_sampler: sampler;
@group(0) @binding(2) var<uniform> aster: AsterEffectUniforms;

// One PCG permutation per display pixel, with a seekable time seed.
fn grain_value(pixel: vec2f) -> f32 {
    let index = u32(pixel.y) * u32(aster.resolution.x) + u32(pixel.x);
    let seed = index ^ bitcast<u32>(aster.time);
    var state = seed * 747796405u + 2891336453u;
    state = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return f32(((state >> 22u) ^ state) >> 8u) * (1.0 / 16777216.0);
}

@fragment
fn aster_effect(@location(0) uv: vec2f) -> @location(0) vec4f {
    let centered = uv * 2.0 - 1.0;
    let curvature = aster.parameters[0].x;
    let warped = centered * (1.0 + curvature * dot(centered, centered));
    let sample_uv = warped * 0.5 + 0.5;
    if (any(sample_uv < vec2f(0.0)) || any(sample_uv > vec2f(1.0))) {
        discard;
    }
    let source = textureSample(aster_source, aster_sampler, sample_uv);
    let scanline = sin(sample_uv.y * aster.resolution.y * 3.14159265);
    let scan = 1.0 - aster.parameters[1].x * (0.5 + 0.5 * scanline);
    var grain = 0.0;
    if aster.parameters[2].x > 0.0 {
        grain = (grain_value(uv * aster.resolution) - 0.5)
            * aster.parameters[2].x * source.a;
    }
    return vec4f(max(source.rgb * scan + grain, vec3f(0.0)), source.a);
}

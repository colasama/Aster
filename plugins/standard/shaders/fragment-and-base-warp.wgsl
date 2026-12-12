

override root_zero_operations: u32 = 0u;

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
  let resolution = settings.resolution_time_exposure.xy;
  let time = settings.resolution_time_exposure.z;
  let effect_count = select(u32(settings.program.x), 0u, root_zero_operations != 0u);
  var warp_time = time;
  var mosaic_offset = vec2f(0.0);
  var uv = input.uv;
  var active_warp_mask = 1.0;
  for (var index = 0u; index < 64u; index += 1u) {
    if (index >= effect_count) { break; }
    let effect = effect_ops[index];
    let code = u32(effect.header.x + 0.5);
    let uv_before_effect = uv;
    let centered = uv - vec2f(0.5);
    switch code {
      case 30u: {
        // Scene evaluation already snapped the local clock in f64.
        if effect.header.z > 0.5 {
          warp_time = effect.header.w;
        } else {
          let rate = max(effect.header.y, 1.0);
          warp_time = floor(warp_time * rate) / rate;
        }
      }
      case 1u: {
        let blocks = max(effect.header.yz, vec2f(1.0));
        uv = (floor(uv * blocks) + vec2f(0.5)) / blocks;
        if effect.header.w < 0.5 { mosaic_offset = active_warp_mask * 0.25 / blocks; }
      }
      case 5u: {
        let delta = centered * resolution;
        let radius = effect.header.z;
        if dot(delta, delta) < radius * radius && radius > 0.0 {
          let falloff = 1.0 - length(delta) / radius;
          uv = rotate2(delta, effect.header.y * falloff * falloff) / resolution + vec2f(0.5);
        }
      }
      case 6u: {
        let delta = centered * resolution;
        let radius = effect.header.y;
        if dot(delta, delta) < radius * radius && radius > 0.0 {
          let falloff = pow(1.0 - length(delta) / radius, max(effect.header.w, 0.01));
          uv -= centered * (effect.header.z * falloff * 0.65);
        }
      }
      case 7u: {
        let direction = vec2f(cos(effect.header.w), sin(effect.header.w));
        let phase = dot(uv * resolution, direction) / max(effect.header.z, 1.0)
          + warp_time * effect.p0.x / 6.283185;
        var wave: f32;
        if effect.p0.y < 0.5 {
          wave = sin(phase * 6.283185);
        } else if effect.p0.y < 1.5 {
          wave = select(-1.0, 1.0, fract(phase) < 0.5);
        } else if effect.p0.y < 2.5 {
          wave = 1.0 - 4.0 * abs(fract(phase + 0.25) - 0.5);
        } else {
          wave = 2.0 * fract(phase + 0.5) - 1.0;
        }
        uv += vec2f(-direction.y, direction.x) * wave * effect.header.y / resolution;
      }
      case 24u: {
        let scale = max(effect.header.w, 0.001);
        let local = centered * resolution - effect.header.yz;
        uv = rotate2(local, -effect.p0.x) / (scale * resolution) + vec2f(0.5);
      }
      case 25u: {
        let position = uv * resolution / max(effect.header.z, 1.0) + vec2f(effect.p0.x + warp_time * 0.1);
        let complexity = clamp(effect.header.w, 1.0, 10.0);
        var frequency = 1.0;
        var amplitude = 0.5;
        var noise = vec2f(0.0);
        for (var octave = 0u; octave < u32(ceil(complexity)); octave += 1u) {
          let weight = amplitude * min(complexity - f32(octave), 1.0);
          let value = vec2f(value_noise(position * frequency),
            value_noise((position + vec2f(31.7, 9.2)) * frequency));
          noise += (value - vec2f(0.5)) * weight;
          frequency *= 2.03;
          amplitude *= 0.5;
        }
        uv += noise * effect.header.y / resolution;
      }
      case 26u: {
        let source = textureSampleLevel(hdr_scene, linear_sampler, uv, 0.0);
        let channels = vec4f(straight_rgb(source), source.a);
        let channel = u32(clamp(effect.header.w, 0.0, 4.0));
        let level = select(luminance(channels.rgb), channels[max(channel, 1u) - 1u], channel != 0u);
        uv += (clamp(level, 0.0, 1.0) * 2.0 - 1.0) * effect.header.yz / resolution;
      }
      case 41u: {
        let direction = vec2f(cos(effect.header.y), sin(effect.header.y));
        let line = (effect.header.z - 0.5) * dot(abs(direction), resolution);
        let distance = dot((uv - vec2f(0.5)) * resolution, direction) - line;
        uv -= 2.0 * min(distance, 0.0) * direction / resolution;
      }
      case 42u: {
        let tiled = (uv - vec2f(0.5)) * max(effect.header.yz, vec2f(0.01)) + vec2f(0.5);
        if effect.header.w > 0.5 {
          uv = vec2f(1.0) - abs(fract(tiled * 0.5) * 2.0 - vec2f(1.0));
        } else {
          uv = fract(tiled);
        }
      }
      case 47u: {
        let centered_uv = (uv - vec2f(0.5)) / max(effect.header.z, 0.01);
        let radial = centered_uv * resolution;
        let radius_squared = 2.0 * dot(radial, radial) / dot(resolution, resolution);
        uv = centered_uv * (1.0 + effect.header.y * radius_squared) + vec2f(0.5);
      }
      case 51u: {
        let segments = max(effect.header.y, 2.0);
        let rotation = effect.header.z;
        let center = vec2f(effect.header.w, effect.p0.x);
        let aspect = vec2f(resolution.x / resolution.y, 1.0);
        let delta = (uv - center) * aspect;
        let radius = length(delta) / max(effect.p0.y, 0.01);
        let sector = 6.283185 / segments;
        let triangle = abs(fract((atan2(delta.y, delta.x) - rotation) / sector + 0.5) * 2.0 - 1.0);
        let folded_angle = triangle * sector * 0.5 + rotation;
        uv = center + vec2f(cos(folded_angle), sin(folded_angle)) * radius / aspect;
      }

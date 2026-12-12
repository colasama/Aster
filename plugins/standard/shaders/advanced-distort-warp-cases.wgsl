
      case 196u: {
        // Equal inner control offsets produce a cubic Bezier with a unit midpoint.
        let weight = 4.0 * uv * (vec2f(1.0) - uv);
        let horizontal = mix(effect.header.w, effect.p0.x, uv.x) * weight.y;
        let vertical = mix(effect.header.y, effect.header.z, uv.y) * weight.x;
        uv -= vec2f(horizontal, vertical) * effect.p0.y / resolution;
      }
      case 197u: {
        let a = (uv - effect.header.yz) * resolution;
        let b = (uv - effect.p0.xy) * resolution;
        let distance = vec2f(length(a), length(b));
        let weight = exp(-distance / max(effect.p0.w, 1.0)) / max(distance, vec2f(0.5));
        uv -= (a * (effect.header.w * weight.x) + b * (effect.p0.z * weight.y)) * effect.p1.x / resolution;
      }
      case 198u: {
        let grid_tile = max(effect.header.yz, vec2f(2.0));
        let grid_offset = effect.p0.yz;
        let grid_pixel = uv * resolution + grid_offset;
        let grid_cell = floor(grid_pixel / grid_tile);
        let grid_center = (grid_cell + vec2f(0.5)) * grid_tile;
        let grid_local = grid_pixel - grid_center;
        let grid_transformed = rotate2(grid_local, -effect.header.w) / max(effect.p0.x, 0.01);
        let grid_uv = (grid_center + grid_transformed - grid_offset) / resolution;
        uv = mix(uv, grid_uv, effect.p0.w);
      }
      case 199u: {
        let local = uv - effect.header.yz;
        let basis = vec2f(dot(effect.p0.xy, local), dot(effect.p0.zw, local));
        let denominator = 1.0 + dot(effect.p1.xy - vec2f(1.0), basis);
        if abs(denominator) > 0.000001 {
          var projected = basis * effect.p1.xy / denominator;
          if effect.header.w != 1.0 && projected.y > 0.0 && projected.y < 1.0 {
            projected.y = pow(projected.y, max(effect.header.w, 0.1));
          }
          uv = mix(uv, projected, effect.p1.z);
        }
      }
      case 200u: {
        let pulse_delta = (uv - effect.header.yz) * resolution;
        let pulse_distance = length(pulse_delta);
        let wave = (pulse_distance - effect.header.w) / max(effect.p0.x, 1.0);
        let envelope = exp(-abs(wave) - pulse_distance * effect.p1.x / max(effect.header.w, 1.0));
        let phase = wave * 6.283185 + warp_time * effect.p0.z + effect.p0.w;
        let offset = sin(phase) * effect.p0.y * envelope / max(pulse_distance, 0.0001);
        uv += pulse_delta * offset * effect.p1.y / resolution;
      }
      case 201u: {
        let slant_amount = tan(clamp(effect.header.y, -1.45, 1.45)) * effect.p0.x;
        if effect.header.w < 0.5 {
          uv.x -= (uv.y - effect.header.z) * slant_amount * resolution.y / resolution.x;
        } else {
          uv.y -= (uv.x - effect.header.z) * slant_amount * resolution.x / resolution.y;
        }
      }
      case 202u: {
        let smear_from = effect.header.yz * resolution;
        let smear_to = vec2f(effect.header.w, effect.p0.x) * resolution;
        let smear_segment = smear_to - smear_from;
        let smear_length_squared = max(dot(smear_segment, smear_segment), 0.0001);
        let smear_progress = clamp(
          dot(uv * resolution - smear_from, smear_segment) / smear_length_squared,
          0.0,
          1.0,
        );
        let smear_nearest = smear_from + smear_segment * smear_progress;
        let smear_distance = length(uv * resolution - smear_nearest);
        let smear_radius = max(effect.p0.y, 1.0);
        let smear_feather = max(effect.p0.w, 0.0001);
        let smear_weight = 1.0 - smoothstep(
          max(smear_radius - smear_feather, 0.0),
          smear_radius + smear_feather,
          smear_distance,
        );
        uv -= smear_segment * effect.p0.z * smear_weight * effect.p1.x / resolution;
      }
      case 203u: {
        let split_center = effect.header.yz * resolution;
        let split_normal = vec2f(-sin(effect.header.w), cos(effect.header.w));
        let split_signed_distance = dot(uv * resolution - split_center, split_normal);
        let split_side = select(-1.0, 1.0, split_signed_distance >= 0.0);
        let split_weight = smoothstep(
          0.0,
          max(effect.p0.y, 0.0001),
          abs(split_signed_distance),
        );
        uv -= split_normal * effect.p0.x * split_side * split_weight * effect.p0.z / resolution;
      }
      case 219u: {
        let scale = mix(1.0, max(effect.header.y, 1.0), effect.p0.x);
        if scale != 1.0 { uv = vec2f(0.5) + (uv - vec2f(0.5)) / scale; }
      }

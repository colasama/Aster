
      case 65u: {
        let spacing = max(effect.header.y, 1.0);
        let center = resolution * 0.5;
        let point = rotate2(input.position.xy - center, -effect.p0.x) + center;
        let radius = effect.header.z * spacing * 0.5;
        var nearest = radius * radius;
        var source = vec2f(0.0);
        // With scatter off, one lattice point suffices. Moving the sphere itself
        // requires testing the possible source cells for each displacement.
        let groups = select(1u, 8u, effect.header.w > 0.0);
        for (var i = 0u; i < groups; i += 1u) {
          let angle = f32(i) * 2.39996323;
          let shifted = point - vec2f(cos(angle), sin(angle)) * (effect.header.w * sqrt(f32(i) / 7.0));
          let cell = floor(shifted / spacing);
          let origin = (cell + 0.5) * spacing;
          let delta = shifted - origin;
          let d2 = dot(delta, delta);
          if d2 < nearest && (groups == 1u || u32(hash(cell) * 8.0) == i) {
            nearest = d2;
            source = origin;
          }
        }
        var rebuilt = vec4f(0.0);
        if nearest < radius * radius {
          let sample_pixel = rotate2(source - center, effect.p0.x) + center;
          let sampled = textureSampleLevel(hdr_scene, linear_sampler, sample_pixel / resolution, 0.0);
          let sphere = clamp(radius - sqrt(nearest), 0.0, 1.0);
          let lighting = 0.35 + 0.65 * sqrt(max(1.0 - nearest / (radius * radius), 0.0));
          rebuilt = vec4f(sampled.rgb * lighting, sampled.a) * sphere;
        }
        let result = mix(vec4f(color * alpha, alpha), rebuilt, effect.p0.y);
        color = straight_rgb(result);
        alpha = result.a;
      }
      case 67u: {
        let start = effect.header.yz * resolution;
        let segment = vec2f(effect.header.w, effect.p0.x) * resolution - start;
        let point = input.position.xy - start;
        let progress = clamp(dot(point, segment) / max(dot(segment, segment), 0.0001), 0.0, 1.0);
        let distance = length(point - segment * progress);
        let beam = 1.0 - smoothstep(-0.5, effect.p0.z + 0.5, distance - effect.p0.y * 0.5);
        let beam_color = mix(effect.p1.xyz, effect.p2.xyz, progress);
        let strength = beam * effect.p0.w * effect.p1.w;
        color += beam_color * strength;
        alpha = max(alpha, min(strength, 1.0));
      }
      case 68u: {
        let distance = length(input.position.xy - effect.header.yz * resolution);
        let size = min(resolution.x, resolution.y);
        let spacing = max(size / max(effect.header.w, 0.1), 1.0);
        let phase = (distance - effect.p0.x * effect_time) / spacing;
        let edge = abs(phase - round(phase)) * spacing - effect.p0.y * 0.5;
        let wave = clamp(0.5 - edge, 0.0, 1.0);
        let fade = mix(1.0, clamp(1.0 - distance / max(size * 0.65, 1.0), 0.0, 1.0), effect.p0.w);
        let strength = wave * fade * effect.p0.z * effect.p1.w;
        color += effect.p1.xyz * strength;
        alpha = max(alpha, min(strength, 1.0));
      }
      case 69u: {
        let start = effect.header.yz * resolution;
        let segment = vec2f(effect.header.w, effect.p0.x) * resolution - start;
        let point = input.position.xy - start;
        let t = clamp(dot(point, segment) / max(dot(segment, segment), 0.0001), 0.0, 1.0);
        let delta = point - segment * t;
        let reach = effect.p0.y * 0.5 + effect.p1.x + effect.p1.y + 1.25;
        if dot(delta, delta) <= reach * reach {
          let normal = vec2f(-segment.y, segment.x) / max(length(segment), 0.0001);
          let noise_position = vec2f(t * max(effect.p0.z, 1.0), effect.p0.w + effect_time * 0.7);
          let jagged = (fractal_noise(noise_position) - 0.5) * effect.p0.y * sin(t * 3.14159265);
          let distance = length(delta - normal * jagged);
          let core = 1.0 - smoothstep(effect.p1.x - 0.5, effect.p1.x + 0.5, distance);
          let halo = 1.0 - smoothstep(effect.p1.x, effect.p1.x + max(effect.p1.y, 0.01), distance);
          let lightning = (core * 2.0 + select(0.0, halo * 0.7, effect.p1.y > 0.0)) * effect.p2.y;
          color += vec3f(effect.p1.zw, effect.p2.x) * lightning;
          alpha = max(alpha, min(lightning, 1.0));
        }
      }
      case 70u: {
        let distance = length(input.position.xy - effect.header.yz * resolution) - effect.header.w;
        let edge = select(abs(distance) - effect.p0.x * 0.5, distance, effect.p0.z > 0.5);
        let shape = 1.0 - smoothstep(-0.5, 0.5 + effect.p0.y, edge);
        let amount = shape * effect.p1.z * effect.p1.w;
        let coverage = alpha + amount * (1.0 - alpha);
        color = mix(color, vec3f(effect.p0.w, effect.p1.xy), amount / max(coverage, 0.00001));
        alpha = coverage;
      }
      case 71u: {
        let delta = input.position.xy - effect.header.yz * resolution;
        let distance = length(delta);
        let radius = max(effect.p0.x, 0.5);
        var spoke = 0.0;
        if distance < radius {
          let angle = atan2(delta.y, select(delta.x, 0.000001, distance == 0.0)) - effect.p0.y;
          let beam = abs(cos(angle * round(effect.header.w) * 0.5));
          spoke = pow(beam, max(effect.p0.z, 0.5)) * (1.0 - smoothstep(radius * 0.08, radius, distance));
        }
        let center_glow = exp(-distance / max(radius * 0.12, 1.0));
        let burst = (spoke + center_glow * 0.7) * effect.p0.w * effect.p1.w;
        color += effect.p1.xyz * burst;
        alpha = max(alpha, min(burst, 1.0));
      }
      case 73u: {
        if effect.header.w < 0.5 && any(effect.header.yz != vec2f(0.0)) && any(abs(uv - 0.5) > vec2f(0.5)) {
          alpha = 0.0;
        }
      }
      case 76u: {
        if effect.p1.w > 0.0 && any(abs(uv - 0.5) > vec2f(0.5)) {
          alpha = 0.0;
        }
      }
      case 77u: {
        let center = effect.header.yz * resolution;
        let delta = input.position.xy - center;
        let distance = length(delta);
        let scale = max(effect.p0.x, 1.0);
        let halo = exp(-distance / (scale * 0.42));
        let ring = 1.0 - smoothstep(3.0, 12.0, abs(distance - scale * 0.72));
        let streak_direction = vec2f(cos(effect.p0.y), sin(effect.p0.y));
        let streak_normal = vec2f(-streak_direction.y, streak_direction.x);
        let across = abs(dot(delta, streak_normal));
        let along = abs(dot(delta, streak_direction));
        let anamorphic = effect.p0.z > 1.5;
        let zoom = effect.p0.z > 0.5 && !anamorphic;
        let streak_width = max(1.0, scale * select(0.045, 0.018, anamorphic));
        let streak = exp(-across / streak_width - along / (scale * select(1.2, 3.2, anamorphic)));
        let lens_axis = resolution * vec2f(0.5) - center;
        let ghost_a = exp(-length(input.position.xy - (center + lens_axis * 0.72)) / (scale * 0.16));
        let ghost_b = exp(-length(input.position.xy - (center + lens_axis * 1.34)) / (scale * 0.1));
        let ghosts = (ghost_a * 0.55 + ghost_b * 0.38) * select(1.0, 1.8, zoom);
        let flare = halo * 1.4 + ring * select(0.42, 0.12, anamorphic) + streak * 0.6 + ghosts;
        let strength = flare * effect.header.w * effect.p1.z;
        color += vec3f(effect.p0.w, effect.p1.xy) * strength;
        alpha = max(alpha, min(strength, 1.0));
      }
      case 78u: {
        let position = input.position.xy / max(effect.header.y, 1.0) + vec2f(effect.header.w * 0.07 + effect_time * 0.03);
        let base_cell = floor(position);
        let local = fract(position);
        var nearest = 10.0;
        var second_nearest = 10.0;
        for (var cell_y = -1; cell_y <= 1; cell_y += 1) {
          for (var cell_x = -1; cell_x <= 1; cell_x += 1) {
            let neighbor = vec2f(f32(cell_x), f32(cell_y));
            let cell = base_cell + neighbor;
            let point = neighbor + vec2f(hash(cell), hash(cell + vec2f(71.3, 19.7)));
            let delta = point - local;
            let candidate = dot(delta, delta);
            second_nearest = min(second_nearest, max(nearest, candidate));
            nearest = min(nearest, candidate);
          }
        }
        nearest = sqrt(nearest);
        var cell_value = 0.0;
        if effect.p0.x > 0.5 && effect.p0.x < 1.5 {
          cell_value = pow(clamp(1.0 - nearest, 0.0, 1.0), max(effect.header.z, 0.01));
        } else if effect.p0.x > 1.5 {
          cell_value = 1.0 - smoothstep(0.12, 0.72, nearest * max(effect.header.z, 0.01));
        } else {
          let border = smoothstep(0.02, 0.18, sqrt(second_nearest) - nearest);
          cell_value = pow(border, 1.0 / max(effect.header.z, 0.01));
        }
        cell_value = select(cell_value, 1.0 - cell_value, effect.p0.y > 0.5);
        let cell_color = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
        let border_color = effect.p1.yzw;
        color = mix(color, mix(border_color, cell_color, cell_value), effect.p2.x);
      }
      case 79u: {
        let direction = vec2f(cos(effect.header.w), sin(effect.header.w));
        let normal = vec2f(-direction.y, direction.x);
        let field = vec2f(
          dot(input.position.xy, normal),
          dot(input.position.xy, direction) - effect_time * effect.header.z,
        );
        let unit = min(resolution.x, resolution.y) / 1080.0;
        let size = vec2f(effect.p0.y, effect.p0.x);
        let grid = max(vec2f(24.0 * unit / max(effect.header.y, 0.05), max(size.y * 2.4, 40.0 * unit)), size + 1.0);
        let point = field / grid;
        let cell = floor(point) + effect.p0.z;
        let random = vec2f(hash(cell), hash(cell + 47.0));
        let delta = (fract(point) - 0.5) * grid - (random - 0.5) * (grid - size - 1.0);
        let mask = clamp(size * 0.5 + 0.5 - abs(delta), vec2f(0.0), vec2f(1.0));
        let streak = mask.x * mask.y * effect.p1.z;
        color += vec3f(effect.p0.w, effect.p1.xy) * streak;
        alpha = max(alpha, streak);
      }
      case 80u: {
        let unit = min(resolution.x, resolution.y) / 1080.0;
        let spacing = max(48.0 * unit / max(effect.header.y, 0.05), 2.0 * effect.header.w + 1.0);
        let row = (input.position.y - effect.header.z * effect_time) / spacing;
        let sway = sin(floor(row) * 1.7 + effect_time) * effect.p0.y;
        let point = vec2f((input.position.x - effect.p0.x * effect_time + sway) / spacing, row);
        let cell = floor(point) + effect.p0.z;
        let depth = 0.35 + hash(cell) * 0.65;
        let center = vec2f(hash(cell + 11.0), hash(cell + 83.0));
        let radius = effect.header.w * depth;
        let delta = (fract(point) - 0.5) * spacing - (center - 0.5) * (spacing - 2.0 * radius - 1.0);
        let flake = (1.0 - smoothstep(radius - 0.5, radius + 0.5, length(delta))) * depth * effect.p1.z;
        color += vec3f(effect.p0.w, effect.p1.xy) * flake;
        alpha = max(alpha, flake);
      }
      case 81u: {
        let block = floor(input.position.xy / max(effect.header.zw, vec2f(2.0)));
        alpha *= wipe_keep(hash(block + vec2f(effect.p0.y)), effect.header.y, effect.p0.x);
      }
      case 82u: {
        let center = vec2f(effect.header.w, effect.p0.x) * resolution;
        let delta = input.position.xy - center;
        let extent = max(abs(center), abs(resolution - center));
        var distance = length(delta);
        var reach = length(extent);
        if effect.header.z > 0.5 && effect.header.z < 1.5 {
          distance = max(abs(delta.x), abs(delta.y));
          reach = max(extent.x, extent.y);
        } else if effect.header.z > 1.5 {
          distance = abs(delta.x) + abs(delta.y);
          reach = extent.x + extent.y;
        }
        // Keep the established centered-circle radius while covering every shape's corners.
        let maximum = max(length(resolution) * 0.55, reach + effect.p0.y);
        let boundary = (1.0 - effect.header.y) * maximum;
        var keep = 1.0 - smoothstep(boundary - effect.p0.y, boundary + effect.p0.y + 0.0001, distance);
        keep = select(keep, 1.0, effect.header.y <= 0.0);
        keep = select(keep, 0.0, effect.header.y >= 1.0);
        keep = select(keep, 1.0 - keep, effect.p0.z > 0.5);
        alpha *= keep;
      }
      case 83u: {
        let horizontal = effect.header.z < 0.5;
        let coordinate = select(uv.y, uv.x, horizontal);
        let span = max(effect.header.w, 1.0 - effect.header.w);
        let axis_size = select(resolution.y, resolution.x, horizontal);
        let distance = abs(coordinate - effect.header.w) / span;
        let outside = wipe_keep(distance, 1.0 - effect.header.y, effect.p0.x / (axis_size * span));
        alpha *= select(1.0 - outside, outside, effect.p0.y > 0.5);
      }
      case 84u: {
        if effect.header.y >= 1.0 {
          alpha = 0.0;
        } else if effect.header.y > 0.0 {
          var position = input.position.xy / max(effect.header.w, 2.0) + vec2f(effect.p0.y + effect_time * 0.04);
          let octaves = u32(clamp(round(effect.p0.x), 1.0, 5.0));
          var amplitude = 1.0;
          var gradient = 0.0;
          var total = 0.0;
          for (var octave = 0u; octave < octaves; octave++) {
            gradient += value_noise(position) * amplitude;
            total += amplitude;
            position *= 2.03;
            amplitude *= 0.5;
          }
          gradient /= total;
          gradient = select(gradient, 1.0 - gradient, effect.p0.z > 0.5);
          alpha *= wipe_keep(gradient, effect.header.y, effect.header.z);
        }
      }
      case 85u: {
        if effect.header.y >= 1.0 {
          alpha = 0.0;
        } else if effect.header.y > 0.0 {
          let center = effect.header.zw * resolution;
          let distance = length(input.position.xy - center);
          let maximum = max(length(max(center, resolution - center)), 1.0);
          let edge = max(effect.p0.y, 0.0001);
          let boundary = mix(-3.0 * edge, maximum + 3.0 * edge, effect.header.y);
          let turbulence = min(effect.p0.x, maximum * 0.36) * min(1.0, 4.0 * min(effect.header.y, 1.0 - effect.header.y));
          if distance < boundary - turbulence * 0.5 - 3.0 * edge {
            alpha = 0.0;
          } else if distance < boundary + turbulence * 0.5 + 3.0 * edge {
            let noise_position = input.position.xy / max(effect.p0.x, 1.0) + vec2f(effect.p0.w + effect_time * 0.08);
            let field = distance - boundary + (fractal_noise(noise_position) - 0.5) * turbulence;
            let hot_edge = 1.0 - smoothstep(edge, edge * 3.0, abs(field));
            color += effect.p1.xyz * hot_edge * effect.p0.z;
            alpha = max(alpha * smoothstep(-edge, edge, field), hot_edge * min(effect.p0.z, 1.0) * 0.75);
          }
        }
      }
      case 86u: {
        let pulse = 1.0 - step(effect.header.z, fract(effect_time * max(effect.header.y, 0.1) + effect.header.w));
        let amount = pulse * effect.p1.x;
        if effect.p0.x < 0.5 {
          color = mix(color, effect.p0.yzw, amount);
        } else if effect.p0.x < 1.5 {
          color += effect.p0.yzw * amount;
        } else {
          color = mix(color, color * effect.p0.yzw, amount);
        }
      }
      case 88u: {
        if effect.p0.z > 0.0 {
          var painted = color;
          if effect.header.z > 0.0 {
            var angle = effect.header.y;
            if effect.header.w > 0.0 {
              let field = input.position.xy / max(effect.p0.x, 2.0);
              angle += (value_noise(field + vec2f(effect_time * 0.03)) - 0.5) * effect.header.w;
            }
            let stroke = vec2f(cos(angle), sin(angle)) * effect.header.z / resolution;
            let samples = vec4f(color * alpha, alpha)
              + textureSampleLevel(hdr_scene, linear_sampler, uv - stroke, 0.0)
              + textureSampleLevel(hdr_scene, linear_sampler, uv - stroke * 0.5, 0.0)
              + textureSampleLevel(hdr_scene, linear_sampler, uv + stroke * 0.5, 0.0)
              + textureSampleLevel(hdr_scene, linear_sampler, uv + stroke, 0.0);
            painted = samples.rgb / max(samples.a, 0.00001);
          }
          let steps = max(effect.p0.y - 1.0, 1.0);
          let posterized = floor(clamp(painted, vec3f(0.0), vec3f(1.0)) * steps + 0.5) / steps;
          color = mix(color, posterized, effect.p0.z);
        }
      }

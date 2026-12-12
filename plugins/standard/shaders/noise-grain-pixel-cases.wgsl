
      case 140u: {
        let grain_position = input.position.xy / max(effect.header.z, 0.25);
        let temporal_seed = floor(effect_time * effect.p1.x * 24.0);
        let noise_position = grain_position + vec2f(temporal_seed);
        let mono_grain = mix(
          hash(floor(noise_position)),
          value_noise(noise_position),
          effect.header.w,
        ) - 0.5;
        let color_grain = vec3f(
          mono_grain,
          mix(
            hash(floor(noise_position) + vec2f(31.7)),
            value_noise(noise_position + vec2f(31.7)),
            effect.header.w,
          ) - 0.5,
          mix(
            hash(floor(noise_position) + vec2f(83.1)),
            value_noise(noise_position + vec2f(83.1)),
            effect.header.w,
          ) - 0.5,
        );
        let level = clamp(luminance(color), 0.0, 1.0);
        let shadow_weight = 1.0 - smoothstep(0.0, 0.5, level);
        let highlight_weight = smoothstep(0.5, 1.0, level);
        let midtone_weight = 1.0 - shadow_weight - highlight_weight;
        let tonal_amount = effect.p0.y * shadow_weight
          + effect.p0.z * midtone_weight
          + effect.p0.w * highlight_weight;
        let grain = mix(vec3f(mono_grain), color_grain, effect.p0.x);
        color += grain * effect.header.y * tonal_amount;
      }
      case 141u: {
        let repaired = median_cross(uv, effect.header.y, color);
        let delta = abs(color - repaired);
        let difference = max(delta.r, max(delta.g, delta.b));
        let defect = smoothstep(effect.header.z, effect.header.z + max(effect.header.w, 0.0001), difference);
        color = mix(color, repaired, defect * effect.p0.x);
      }
      case 142u: {
        color = mix(color, median_cross(uv, effect.header.y, color), effect.header.z);
      }
      case 143u: {
        let noise_position = floor(input.position.xy / max(effect.header.w, 0.25));
        let noise_value = hash(noise_position + vec2f(floor(effect.p0.x * effect_time * 24.0))) - 0.5;
        if effect.header.z < 0.5 {
          alpha += noise_value * effect.header.y;
        } else if effect.header.z < 1.5 {
          alpha *= 1.0 + noise_value * effect.header.y * 2.0;
        } else {
          alpha = mix(alpha, noise_value + 0.5, effect.header.y);
        }
        if effect.p0.y > 0.5 {
          alpha = clamp(alpha, 0.0, 1.0);
        }
      }
      case 144u: {
        let cell = floor(input.position.xy / max(effect.p0.x, 0.25)) + effect.p0.y;
        let noise = vec3f(hash(cell), hash(cell + 83.1), hash(cell + 31.7)) - 0.5;
        let offset = noise * effect.header.ywz;
        color = hsl_rgb(rgb_hsl(color) + offset) + max(color - vec3f(1.0), vec3f(0.0));
      }
      case 145u: {
        let seed = floor(effect.p0.x * effect_time * 24.0) + effect.p0.y;
        let cell = floor(input.position.xy / max(effect.header.w, 0.25)) + seed;
        let noise = vec3f(hash(cell + 37.0), hash(cell + 91.0), hash(cell)) - 0.5;
        let offset = noise * effect.header.y * vec3f(6.2831853 * effect.header.z, effect.header.z, 1.0);
        color = hsl_rgb(rgb_hsl(color) + offset) + max(color - vec3f(1.0), vec3f(0.0));
      }
      case 146u: {
        let original = color;
        let low_frequency = sample_blur(uv, effect.header.y);
        let detail = abs(luminance(original - low_frequency));
        let grain_weight = 1.0 - smoothstep(
          effect.header.z,
          effect.header.z + effect.header.w + 0.0001,
          detail,
        );
        color = mix(original, low_frequency, grain_weight * effect.p0.x);
      }
      case 147u: {
        let noise_position = input.position.xy / max(effect.p0.x, 1.0)
          + vec2f(effect.p0.y + effect_time * 0.08);
        var turbulence = fractal_noise(noise_position);
        if effect.header.y > 0.5 && effect.header.y < 1.5 {
          turbulence = abs(turbulence * 2.0 - 1.0);
        } else if effect.header.y > 1.5 {
          turbulence = mix(turbulence, value_noise(noise_position * 3.2), 0.45);
        }
        turbulence = clamp((turbulence - 0.5) * effect.header.z + 0.5 + effect.header.w, 0.0, 1.0);
        let generated = vec3f(turbulence);
        var blended = generated;
        if effect.p0.w > 0.5 && effect.p0.w < 1.5 {
          blended = select(
            2.0 * color * generated,
            vec3f(1.0) - 2.0 * (vec3f(1.0) - color) * (vec3f(1.0) - generated),
            color >= vec3f(0.5),
          );
        } else if effect.p0.w > 1.5 && effect.p0.w < 2.5 {
          blended = color + generated;
        } else if effect.p0.w > 2.5 {
          blended = color * generated;
        }
        color = mix(color, blended, effect.p0.z);
      }

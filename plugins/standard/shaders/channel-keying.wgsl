      case 108u: {
        let channel_values = array<f32, 7>(
          color.r,
          color.g,
          color.b,
          alpha,
          luminance(color),
          1.0,
          0.0,
        );
        let remapped = vec4f(
          channel_values[u32(clamp(effect.header.y, 0.0, 6.0))],
          channel_values[u32(clamp(effect.header.z, 0.0, 6.0))],
          channel_values[u32(clamp(effect.header.w, 0.0, 6.0))],
          channel_values[u32(clamp(effect.p0.x, 0.0, 6.0))],
        );
        color = remapped.rgb;
        alpha = clamp(remapped.a, 0.0, 1.0);
      }
      case 109u: {
        let original = color;
        let operand = effect.header.z;
        if effect.header.y < 0.5 {
          color += operand;
        } else if effect.header.y < 1.5 {
          color -= operand;
        } else if effect.header.y < 2.5 {
          color *= operand;
        } else if effect.header.y < 3.5 {
          let divisor = max(abs(operand), 0.0001) * select(-1.0, 1.0, operand >= 0.0);
          color /= divisor;
        } else if effect.header.y < 4.5 {
          color = vec3f(1.0) - (vec3f(1.0) - color) * (1.0 - operand);
        } else {
          color = abs(color - vec3f(operand));
        }
        if effect.header.w > 0.5 {
          color = clamp(color, vec3f(0.0), vec3f(1.0));
        }
        color = mix(original, color, effect.p0.x);
      }
      case 110u: {
        let input_range = max(effect.header.z - effect.header.y, 0.0001);
        var mapped_alpha = clamp((alpha - effect.header.y) / input_range, 0.0, 1.0);
        mapped_alpha = matte_gamma(mapped_alpha, effect.header.w);
        mapped_alpha = mix(effect.p0.x, effect.p0.y, mapped_alpha);
        alpha = select(mapped_alpha, 1.0 - mapped_alpha, effect.p0.z > 0.5);
      }
      case 111u: {
        if alpha > 0.0 && alpha < 1.0 && effect.p0.x > 0.0 {
          let edge_ratio = (1.0 - alpha) / max(alpha, 0.05);
          var corrected = max(color + (color - effect.header.yzw) * edge_ratio, vec3f(0.0));
          if effect.p0.y > 0.5 {
            corrected *= luminance(color) / max(luminance(corrected), 0.0001);
          }
          color = mix(color, corrected, effect.p0.x);
        }
      }
      case 112u: {
        let distance = length(color - effect.header.yzw);
        let keep = smoothstep(effect.p0.x, effect.p0.x + max(effect.p0.y, 0.0001), distance);
        alpha *= select(keep, 1.0 - keep, effect.p0.z > 0.5);
      }
      case 113u: {
        let distance = length(color - effect.header.yzw);
        let color_match = 1.0 - smoothstep(
          effect.p0.x,
          effect.p0.x + effect.p0.w + 0.0001,
          distance,
        );
        let level = luminance(color);
        let lower = smoothstep(effect.p0.y - effect.p0.w, effect.p0.y + effect.p0.w + 0.0001, level);
        let upper = 1.0 - smoothstep(effect.p0.z - effect.p0.w, effect.p0.z + effect.p0.w + 0.0001, level);
        var matte = color_match * lower * upper;
        matte = select(matte, 1.0 - matte, effect.p1.x > 0.5);
        alpha *= matte;
      }
      case 114u: {
        let radius = abs(effect.header.y);
        let dilate = effect.header.y < 0.0;
        let diagonal = select(0.7071068, 1.0, effect.header.w > 0.5);
        let count = u32(clamp(round(effect.p0.x), 1.0, 4.0));
        var limit = alpha;
        var foreground = color;
        for (var ring = 1u; ring <= count; ring++) {
          if radius == 0.0 || select(limit <= 0.0, limit >= 1.0, dilate) { break; }
          let distance = radius * f32(ring);
          let neighbors = matte_neighbors(uv, distance);
          let offset = vec2f(diagonal * distance) / resolution;
          let opposite = vec2f(offset.x, -offset.y);
          let a = textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0);
          let b = textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0);
          let c = textureSampleLevel(hdr_scene, linear_sampler, uv + opposite, 0.0);
          let d = textureSampleLevel(hdr_scene, linear_sampler, uv - opposite, 0.0);
          if dilate {
            let corner = max(max(a.a, b.a), max(c.a, d.a));
            if max(neighbors.maximum, corner) > limit {
              foreground = select(neighbors.foreground, straight_rgb(a + b + c + d), corner > neighbors.maximum);
              limit = max(neighbors.maximum, corner);
            }
          } else {
            limit = min(limit, min(neighbors.minimum, min(min(a.a, b.a), min(c.a, d.a))));
          }
        }
        let reach = radius * f32(count);
        let result = mix(alpha, limit, reach / max(reach + effect.header.z, 0.0001));
        if result > alpha { color = mix(color, foreground, (result - alpha) / result); }
        alpha = result;
      }
      case 115u: {
        let screen = effect.header.yzw;
        let source_luma = luminance(color);
        let source_chroma = color - source_luma;
        let key = screen - luminance(screen);
        let key_power = dot(key, key);
        let strength = max(dot(source_chroma, key) / max(key_power, 0.00001), 0.0);
        let residual = length(source_chroma - key * strength);
        let balance = mix(0.5, 1.5, effect.p0.y);
        let rejection = residual * balance * inverseSqrt(max(key_power, 0.00001));
        let match_strength = max(strength - rejection, 0.0) * effect.p0.x;
        let softness = mix(0.35, 0.5, effect.p1.x);
        var raw = 1.0 - smoothstep(0.5 - softness, 0.5 + softness, match_strength);
        if key_power <= 0.00001 {
          raw = smoothstep(0.0, max(effect.p1.x, 0.0001), abs(source_luma - luminance(screen)));
        }
        let clipped = clamp((raw - effect.p0.z) / max(effect.p0.w - effect.p0.z, 0.0001), 0.0, 1.0);
        let spill = strength * effect.p1.y * (1.0 - raw);
        var despilled = max(color - key * spill, vec3f(0.0));
        despilled += source_luma - luminance(despilled);
        color = mix(color, max(despilled, vec3f(0.0)), effect.p1.z);
        alpha *= mix(1.0, clipped, effect.p1.z);
      }

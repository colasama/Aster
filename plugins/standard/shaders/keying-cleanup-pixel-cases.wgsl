      case 235u: {
        let neighbors = matte_neighbors(uv, effect.header.y);
        let edge = max(alpha, neighbors.maximum) - min(alpha, neighbors.minimum);
        let stable = mix(alpha, neighbors.mean, edge * effect.p0.x * 0.8);
        let contrasted = clamp((stable - 0.5) * effect.header.w + 0.5, 0.0, 1.0);
        alpha = mix(alpha, contrasted, effect.header.z * effect.p0.y);
      }
      case 236u: {
        let radius = abs(effect.p0.x) + effect.p0.y;
        var source = alpha;
        if radius > 0.0 {
          let neighbors = matte_neighbors(uv, radius);
          let smooth_alpha = mix(alpha, neighbors.mean, 0.5 * effect.p0.y / radius);
          source = matte_shift(smooth_alpha, neighbors, abs(effect.p0.x) / radius * sign(effect.p0.x));
        }
        var clipped = clamp((source - effect.header.y) / max(effect.header.z - effect.header.y, 0.0001), 0.0, 1.0);
        clipped = matte_gamma(clipped, effect.header.w);
        alpha = mix(alpha, select(clipped, 1.0 - clipped, effect.p0.z > 0.5), effect.p0.w);
      }
      case 237u: {
        if alpha < effect.p0.x {
          let neighbors = matte_neighbors(uv, effect.header.y);
          let core = smoothstep(
            effect.header.z - effect.header.w,
            effect.header.z + effect.header.w + 0.0001,
            neighbors.minimum,
          );
          let filled = mix(alpha, max(alpha, core * effect.p0.x), effect.p0.y);
          color = mix(color, neighbors.foreground, (filled - alpha) / max(filled, 0.00001));
          alpha = filled;
        }
      }
      case 238u: {
        let filling = effect.header.w < 0.5;
        if (alpha < effect.header.z) == filling {
          let neighbors = matte_neighbors(uv, effect.header.y);
          let isolated = select((neighbors.maximum < effect.header.z), (neighbors.minimum >= effect.header.z), filling);
          if isolated {
            let result = mix(alpha, neighbors.mean, effect.p0.x * effect.p0.y);
            if filling {
              color = mix(color, neighbors.foreground, (result - alpha) / max(result, 0.00001));
            }
            alpha = result;
          }
        }
      }
      case 239u: {
        if alpha < effect.header.w + 0.08 {
          let neighbors = matte_neighbors(uv, effect.header.y);
          if neighbors.mean > 0.00001 {
            let edge = 1.0 - smoothstep(effect.header.w, effect.header.w + 0.08, alpha);
            color = mix(color, neighbors.foreground, edge * effect.header.z * effect.p0.x);
          }
        }
      }
      case 240u: {
        let neighbors = matte_neighbors(uv, effect.header.y);
        let edge = max(alpha, neighbors.maximum) - min(alpha, neighbors.minimum);
        if edge > 0.0 && neighbors.mean > 0.00001 {
          var blended = mix(color, neighbors.foreground, effect.header.z);
          if effect.header.w > 0.5 {
            blended *= luminance(color) / max(luminance(blended), 0.0001);
          }
          color = mix(color, blended, edge * effect.p0.x);
        }
      }
      case 241u: {
        let level = luminance(color);
        let chroma = effect.header.yzw - luminance(effect.header.yzw);
        let direction = chroma * inverseSqrt(max(dot(chroma, chroma), 0.00001));
        let projection = max(dot(color - level, direction), 0.0);
        let selection = smoothstep(effect.p0.z, effect.p0.z + 0.08, projection);
        let suppression = projection * effect.p0.x * mix(0.5, 1.5, effect.p0.y);
        let correction = mix(max(direction, vec3f(0.0)), direction, effect.p0.w);
        var result = max(color - correction * suppression, vec3f(0.0));
        if effect.p0.w > 0.5 {
          result *= level / max(luminance(result), 0.0001);
        }
        color = mix(color, result, selection * effect.p1.x);
      }
      case 242u: {
        let start = effect.header.yz * resolution;
        let end = vec2f(effect.header.w, effect.p0.x) * resolution;
        let segment = end - start;
        let squared = max(dot(segment, segment), 0.0001);
        let progress = clamp(dot(input.position.xy - start, segment) / squared, 0.0, 1.0);
        let delta = input.position.xy - (start + segment * progress);
        let outer = effect.p0.y * 0.5 + max(effect.p0.z, 0.0001);
        if dot(delta, delta) < outer * outer {
          let normal = select(vec2f(-segment.y, segment.x) * inverseSqrt(squared), vec2f(1.0, 0.0), squared <= 0.0001);
          let offset = normal * effect.p0.w / resolution;
          let a = textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0);
          let b = textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0);
          let mask = 1.0 - smoothstep(effect.p0.y * 0.5, outer, length(delta));
          color = mix(color, straight_rgb(a + b), mask * effect.p1.x);
        }
      }

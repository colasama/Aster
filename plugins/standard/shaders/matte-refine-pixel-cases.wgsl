      case 172u: {
        let neighbors = matte_neighbors(uv, effect.header.y);
        let shifted = matte_shift(alpha, neighbors, effect.header.z);
        let contrasted = (shifted - 0.5) * effect.header.w + 0.5;
        let clipped = clamp(
          (contrasted - effect.p0.x) / max(effect.p0.y - effect.p0.x, 0.0001),
          0.0,
          1.0,
        );
        let edge = max(alpha, neighbors.maximum) - min(alpha, neighbors.minimum);
        if neighbors.mean > 0.00001 {
          color = mix(color, neighbors.foreground, edge * effect.p0.z);
        }
        alpha = clipped;
      }
      case 173u: {
        let neighbors = matte_neighbors(uv, effect.header.y);
        let soft_alpha = mix(alpha, neighbors.mean, effect.header.z * 0.8);
        let shifted = matte_shift(soft_alpha, neighbors, effect.header.w);
        let edge = max(alpha, neighbors.maximum) - min(alpha, neighbors.minimum);
        let refined = clamp((shifted - 0.5) * effect.p0.x + 0.5, 0.0, 1.0);
        if neighbors.mean > 0.00001 {
          color = mix(color, neighbors.foreground, edge * effect.p0.y * effect.p0.z);
        }
        alpha = mix(alpha, refined, effect.p0.z);
      }
      case 174u: {
        let blurred = style_field(uv, effect.header.y, resolution);
        var expanded = blurred.a;
        if effect.header.z != 0.0 {
          let neighbors = matte_neighbors(uv, effect.header.y);
          expanded = matte_shift(expanded, neighbors, effect.header.z);
        }
        let feathered = matte_gamma(clamp(expanded, 0.0, 1.0), effect.header.w);
        if feathered > alpha && blurred.a > 0.00001 && effect.p0.y < 0.5 {
          color = mix(color, straight_rgb(blurred), (feathered - alpha) / feathered);
        }
        alpha = select(feathered, 1.0 - feathered, effect.p0.y > 0.5) * effect.p0.x;
      }
      case 175u: {
        let neighbors = matte_neighbors(uv, effect.p0.x);
        let clipped = clamp((alpha - effect.header.y) / max(effect.header.z - effect.header.y, 0.0001), 0.0, 1.0);
        var cleaned = matte_gamma(clipped, effect.header.w);
        cleaned = mix(cleaned, neighbors.mean, effect.p0.y * 0.8);
        cleaned = max(cleaned, neighbors.minimum * effect.p0.z);
        if cleaned > alpha && neighbors.mean > 0.00001 && effect.p0.w < 0.5 {
          color = mix(color, neighbors.foreground, (cleaned - alpha) / cleaned);
        }
        alpha = select(cleaned, 1.0 - cleaned, effect.p0.w > 0.5);
      }
      case 176u: {
        if alpha > 0.0 && alpha < 1.0 {
          let neighbors = matte_neighbors(uv, effect.p0.y);
          let edge = pow(max(alpha, neighbors.maximum) - min(alpha, neighbors.minimum), effect.p0.z);
          var corrected = max(
            color + (color - effect.header.yzw) * (1.0 - alpha) / max(alpha, 0.08),
            vec3f(0.0),
          );
          if effect.p0.w > 0.5 {
            corrected *= luminance(color) / max(luminance(corrected), 0.0001);
          }
          color = mix(color, corrected, edge * effect.p0.x);
        }
      }
      case 177u: {
        if alpha > 0.0 {
          let blurred = style_field(uv, effect.p0.x, resolution).a;
          let edge = pow(clamp(2.0 * (alpha - blurred), 0.0, 1.0), max(1.0 - effect.p0.z, 0.01));
          let wrap = effect.header.yzw * effect.p0.y;
          var wrapped = vec3f(1.0) - (vec3f(1.0) - color) * (vec3f(1.0) - wrap);
          if effect.p0.w > 0.5 && effect.p0.w < 1.5 {
            wrapped = color + wrap;
          } else if effect.p0.w > 1.5 {
            wrapped = wrap;
          }
          color = mix(color, wrapped, edge * effect.p1.x);
        }
      }
      case 178u: {
        if alpha > 0.0 {
          let direction = vec2f(cos(effect.header.w), sin(effect.header.w));
          let offset = direction * effect.header.y / resolution;
          let height = (style_alpha_at(uv - offset) - style_alpha_at(uv + offset)) * effect.header.z;
          let highlight = max(height, 0.0) * effect.p0.w;
          let shadow = max(-height, 0.0) * effect.p1.w;
          color += effect.p0.xyz * highlight;
          color = mix(color, effect.p1.xyz, clamp(shadow, 0.0, 1.0));
        }
      }
      case 179u: {
        let dilate = effect.header.z > 0.5;
        let count = u32(clamp(round(effect.p0.x), 1.0, 4.0));
        var morphed = alpha;
        var foreground = color;
        for (var ring = 1u; ring <= count; ring++) {
          if select(morphed <= 0.0, morphed >= 1.0, dilate) { break; }
          let neighbors = matte_neighbors(uv, effect.header.y * f32(ring));
          if dilate && neighbors.maximum > morphed { foreground = neighbors.foreground; }
          morphed = select(min(morphed, neighbors.minimum), max(morphed, neighbors.maximum), dilate);
        }
        let result = mix(morphed, alpha, effect.header.w);
        if result > alpha { color = mix(color, foreground, (result - alpha) / result); }
        alpha = result;
      }

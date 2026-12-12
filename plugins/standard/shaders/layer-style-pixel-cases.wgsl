
      case 132u: {
        if alpha < 1.0 && effect.p0.x > 0.0 {
          let field = style_alpha_field(uv, effect.p0.y, effect.p0.z, resolution);
          let glow_alpha = pow(clamp(field, 0.0, 1.0), max(effect.p0.w, 0.05)) * effect.p0.x;
          let result = style_under(color, alpha, effect.header.yzw, glow_alpha);
          color = result.rgb;
          alpha = result.a;
        }
      }
      case 133u: {
        if alpha > 0.0 && effect.p0.x > 0.0 {
          let blurred = style_field(uv, effect.p0.y, resolution).a;
          let edge = clamp(2.0 * (alpha - blurred), 0.0, 1.0);
          let source = select(edge, 1.0 - edge, effect.p0.w > 0.5);
          let field = min(1.0, source / max(1.0 - effect.p0.z, 0.01));
          color += effect.header.yzw * field * effect.p0.x;
        }
      }
      case 134u: {
        let outside = effect.p0.z < 0.5;
        let centered_stroke = effect.p0.z > 1.5;
        if effect.p0.x > 0.0 && (centered_stroke || select((alpha > 0.0), (alpha < 1.0), outside)) {
          let radius = select(effect.p0.y, effect.p0.y * 0.5, centered_stroke);
          let neighbors = matte_neighbors(uv, radius);
          let diagonal = vec2f(radius * 0.7071068) / resolution;
          let opposite = vec2f(diagonal.x, -diagonal.y);
          let a = style_alpha_at(uv + diagonal);
          let b = style_alpha_at(uv - diagonal);
          let c = style_alpha_at(uv + opposite);
          let d = style_alpha_at(uv - opposite);
          let minimum = min(neighbors.minimum, min(min(a, b), min(c, d)));
          let maximum = max(neighbors.maximum, max(max(a, b), max(c, d)));
          let inner = select(max(alpha - minimum, 0.0), 0.0, outside);
          let outer = select(0.0, max(maximum - alpha, 0.0), outside || centered_stroke);
          let result = alpha + outer * effect.p0.x;
          let coverage = (outer + inner) * effect.p0.x / max(result, 0.00001);
          color = mix(color, effect.header.yzw, coverage);
          alpha = result;
        }
      }
      case 135u: {
        if alpha > 0.0 && effect.p0.x > 0.0 {
          let direction = vec2f(cos(effect.p0.y), sin(effect.p0.y));
          let shadow_uv = uv - direction * effect.p0.z / resolution;
          let shifted = style_field(shadow_uv, effect.p0.w, resolution).a;
          let shadow = clamp((1.0 - shifted) / max(1.0 - effect.p1.x, 0.01), 0.0, 1.0);
          color = mix(color, effect.header.yzw, shadow * effect.p0.x);
        }
      }
      case 136u: {
        let direction = vec2f(cos(effect.p0.x), sin(effect.p0.x));
        let offset = direction * effect.header.w / resolution;
        let height = (style_alpha_at(uv - offset) - style_alpha_at(uv + offset)) * effect.header.z;
        let outer_only = effect.header.y > 0.5 && effect.header.y < 1.5;
        if !outer_only && alpha > 0.0 {
          let highlight = max(height, 0.0) * effect.p1.x;
          let shadow = max(-height, 0.0) * effect.p2.x;
          color += effect.p0.yzw * highlight;
          color = mix(color, effect.p1.yzw, clamp(shadow, 0.0, 1.0));
        }
        if effect.header.y > 0.5 && alpha < 1.0 {
          let relief = select(height, -height, outer_only || effect.header.y > 2.5);
          let tint = select(effect.p1.yzw, effect.p0.yzw, relief > 0.0);
          let opacity = select(effect.p2.x, effect.p1.x, relief > 0.0);
          let result = style_under(color, alpha, tint, abs(relief) * opacity);
          color = result.rgb;
          alpha = result.a;
        }
      }
      case 137u: {
        if alpha > 0.0 && effect.p0.x > 0.0 {
          let direction = vec2f(cos(effect.p0.y), sin(effect.p0.y));
          let offset = direction * effect.p0.z / resolution;
          let satin = satin_contour(uv, offset, effect.p0.w, resolution);
          color = mix(color, effect.header.yzw, select(satin, 1.0 - satin, effect.p1.x > 0.5) * effect.p0.x);
        }
      }
      case 138u: {
        color = mix(color, style_blend(color, effect.header.yzw, effect.p0.y), effect.p0.x);
      }
      case 139u: {
        let direction = vec2f(cos(effect.p0.x), sin(effect.p0.x));
        let span = dot(abs(direction), resolution) * max(effect.p1.x, 0.01);
        let progress = clamp(dot((uv - vec2f(0.5)) * resolution, direction) / span + 0.5, 0.0, 1.0);
        let gradient = mix(effect.header.yzw, effect.p0.yzw, progress);
        color = mix(color, style_blend(color, gradient, effect.p1.z), effect.p1.y);
      }

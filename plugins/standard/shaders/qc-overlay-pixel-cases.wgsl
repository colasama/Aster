
      case 259u: {
        let zebra_direction = vec2f(cos(effect.header.w), sin(effect.header.w));
        let zebra_coordinate = dot(input.position.xy, zebra_direction) / max(effect.header.z, 2.0);
        let zebra_stripe = step(0.5, fract(zebra_coordinate));
        let zebra_highlight = step(effect.header.y, luminance(color));
        let zebra_amount = zebra_stripe * zebra_highlight * effect.p0.w * effect.p1.x;
        color = mix(color, effect.p0.xyz, zebra_amount);
      }
      case 260u: {
        var target_rgb = color;
        var luma = luminance(color);
        var headroom = 1.0;
        if effect.header.y > 1.5 {
          headroom = 2.0;
        } else if effect.header.y > 0.5 {
          // D65 linear sRGB to Display P3.
          target_rgb = vec3f(
            dot(color, vec3f(0.822462, 0.177538, 0.0)),
            dot(color, vec3f(0.033194, 0.966806, 0.0)),
            dot(color, vec3f(0.017083, 0.072397, 0.910520))
          );
          luma = dot(target_rgb, vec3f(0.228975, 0.691739, 0.079286));
        }
        let outside = any(target_rgb < vec3f(-0.0001)) || any(target_rgb > vec3f(effect.header.z * headroom));
        let saturated = any(abs(target_rgb - luma) > vec3f(effect.header.w * headroom));
        let amount = select(0.0, effect.p0.w * effect.p1.x, outside || saturated);
        color = mix(color, effect.p0.xyz, amount);
      }
      case 261u: {
        let focus_offset = vec2f(effect.header.y) / resolution;
        let focus_horizontal = luminance(
          textureSample(hdr_scene, linear_sampler, uv + vec2f(focus_offset.x, 0.0)).rgb
        ) - luminance(
          textureSample(hdr_scene, linear_sampler, uv - vec2f(focus_offset.x, 0.0)).rgb
        );
        let focus_vertical = luminance(
          textureSample(hdr_scene, linear_sampler, uv + vec2f(0.0, focus_offset.y)).rgb
        ) - luminance(
          textureSample(hdr_scene, linear_sampler, uv - vec2f(0.0, focus_offset.y)).rgb
        );
        let focus_edge = smoothstep(effect.header.z, effect.header.z + 0.04, length(vec2f(focus_horizontal, focus_vertical)));
        let focus_color = vec3f(effect.header.w, effect.p0.x, effect.p0.y);
        color = mix(color, focus_color, focus_edge * effect.p0.z * effect.p0.w);
      }
      case 262u: {
        let boundary_range = sample_alpha_cross(uv, effect.header.y);
        let boundary_edge = smoothstep(
          effect.header.z,
          effect.header.z + 0.08,
          boundary_range.y - boundary_range.x,
        );
        let boundary_color = vec3f(effect.header.w, effect.p0.x, effect.p0.y);
        color = mix(color, boundary_color, boundary_edge * effect.p0.z * effect.p0.w);
      }

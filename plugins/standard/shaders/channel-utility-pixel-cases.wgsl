
      case 204u: {
        let source = matte_channel(color, alpha, effect.header.y);
        let shifted = clamp(select(source, 1.0 - source, effect.header.z > 0.5), 0.0, 1.0);
        if effect.header.w < 0.5 {
          color *= mix(1.0, shifted / max(alpha, 0.0001), effect.p0.x);
        }
        alpha = mix(alpha, shifted, effect.p0.x);
      }
      case 205u: {
        let combine_original = color;
        if effect.header.y < 0.5 {
          let combine_luminance = luminance(color);
          color = vec3f(
            combine_luminance,
            (color.b - combine_luminance) / 1.8556 + 0.5,
            (color.r - combine_luminance) / 1.5748 + 0.5,
          );
        } else if effect.header.y < 1.5 {
          let combine_y = color.r;
          let combine_cb = color.g - 0.5;
          let combine_cr = color.b - 0.5;
          color = vec3f(
            combine_y + 1.5748 * combine_cr,
            combine_y - 0.18732427 * combine_cb - 0.46812427 * combine_cr,
            combine_y + 1.8556 * combine_cb,
          );
        } else {
          let combine_y = luminance(color);
          color = vec3f(combine_y, color.b - combine_y + 0.5, color.r - combine_y + 0.5);
        }
        color = mix(combine_original, color, effect.header.z);
      }
      case 206u: {
        if effect.p0.x > 0.0 && alpha < 1.0 {
          let result = style_under(color, alpha, effect.header.yzw, effect.p0.x);
          color = result.rgb;
          alpha = result.a;
        }
      }
      case 207u: {
        color *= mix(1.0, alpha, effect.header.y);
      }
      case 208u: {
        let divisor = max(alpha, max(effect.header.y, 0.0001));
        color *= mix(1.0, 1.0 / divisor, effect.header.z);
      }
      case 209u: {
        let luminance_range = max(effect.header.z - effect.header.y, 0.0001);
        var luminance_matte = clamp((luminance(color) - effect.header.y) / luminance_range, 0.0, 1.0);
        luminance_matte = matte_gamma(luminance_matte, effect.header.w);
        luminance_matte = select(luminance_matte, 1.0 - luminance_matte, effect.p0.x > 0.5);
        var combined_matte = luminance_matte;
        if effect.p0.y > 0.5 && effect.p0.y < 1.5 {
          combined_matte *= alpha;
        } else if effect.p0.y > 1.5 {
          combined_matte = max(alpha, luminance_matte);
        }
        alpha = mix(alpha, combined_matte, effect.p0.z);
      }
      case 210u: {
        let value = matte_channel(color, alpha, effect.header.y);
        let feather = max(0.00001, effect.header.w);
        let matte = smoothstep(effect.header.z - feather, effect.header.z + feather, value);
        alpha = mix(alpha, select(matte, 1.0 - matte, effect.p0.x > 0.5), effect.p0.y);
      }
      case 211u: {
        let minimum = min(effect.header.y, effect.header.z);
        let maximum = max(effect.header.y, effect.header.z);
        let knee = min(effect.header.w, 0.5 * (maximum - minimum));
        let level = luminance(color);
        let value = select(color, vec3f(level), effect.p0.x > 0.5);
        var limited = clamp(value, vec3f(minimum), vec3f(maximum));
        if knee > 0.0 {
          // Match the slope of the linear interval at both shoulders.
          let low = clamp(value - minimum + knee, vec3f(0.0), vec3f(2.0 * knee));
          let high = clamp(maximum + knee - value, vec3f(0.0), vec3f(2.0 * knee));
          limited = select(limited, minimum + low * low / (4.0 * knee), value < vec3f(minimum + knee));
          limited = select(limited, maximum - high * high / (4.0 * knee), value > vec3f(maximum - knee));
        }
        if effect.p0.x > 0.5 {
          if level > 0.0001 {
            limited = color * (limited.x / level);
          } else {
            limited = color + (limited.x - level);
          }
        }
        color = mix(color, limited, effect.p0.y);
      }


      case 188u: {
        let slope_offset = max(color * effect.header.yzw + effect.p0.xyz, vec3f(0.0));
        let power = max(vec3f(effect.p0.w, effect.p1.xy), vec3f(0.01));
        color = slope_offset;
        if any(power != vec3f(1.0)) { color = pow(color, power); }
        color = mix(vec3f(luminance(color)), color, effect.p1.z);
      }
      case 189u: {
        let lgg_lift = effect.header.yzw;
        let lgg_gamma = effect.p0.xyz;
        let lgg_gain = vec3f(effect.p0.w, effect.p1.x, effect.p1.y);
        color = pow(max(color + lgg_lift, vec3f(0.0)), vec3f(1.0) / max(lgg_gamma, vec3f(0.01)))
          * lgg_gain * effect.p1.z;
      }
      case 190u: {
        let wheel_level = luminance(color);
        let shadow_weight = 1.0 - smoothstep(0.0, max(effect.p0.w, 0.001), wheel_level);
        let highlight_weight = smoothstep(effect.p1.x, 1.0, wheel_level);
        let midtone_weight = clamp(1.0 - shadow_weight - highlight_weight, 0.0, 1.0);
        var wheel_color = color;
        wheel_color += (hue_color(effect.header.y) - vec3f(0.5)) * effect.header.z * shadow_weight;
        wheel_color += (hue_color(effect.header.w) - vec3f(0.5)) * effect.p0.x * midtone_weight;
        wheel_color += (hue_color(effect.p0.y) - vec3f(0.5)) * effect.p0.z * highlight_weight;
        let wheel_luminance = luminance(wheel_color);
        color = mix(vec3f(wheel_luminance), wheel_color, effect.p1.y);
      }
      case 191u: {
        let secondary_level = luminance(color);
        let hsl = rgb_hsl(color);
        let secondary_chroma = hsl.y;
        let secondary_distance = hue_distance(hsl.x, effect.header.y);
        let secondary_limit = abs(effect.header.z);
        let secondary_softness = max(effect.p0.w, 0.0001);
        let hue_key = 1.0 - smoothstep(
          secondary_limit, secondary_limit + secondary_softness, secondary_distance,
        );
        let saturation_key = smoothstep(
          effect.header.w - secondary_softness,
          effect.header.w + secondary_softness,
          secondary_chroma,
        ) * (1.0 - smoothstep(
          effect.p0.x - secondary_softness,
          effect.p0.x + secondary_softness,
          secondary_chroma,
        ));
        let luminance_key = smoothstep(
          effect.p0.y - secondary_softness,
          effect.p0.y + secondary_softness,
          secondary_level,
        ) * (1.0 - smoothstep(
          effect.p0.z - secondary_softness,
          effect.p0.z + secondary_softness,
          secondary_level,
        ));
        var qualification = hue_key * saturation_key * luminance_key;
        qualification = select(qualification, 1.0 - qualification, effect.p1.w > 0.5);
        let adjusted = vec3f(hsl.x + effect.p1.x, hsl.y * effect.p1.y, hsl.z + effect.p1.z);
        let secondary_corrected = hsl_rgb(adjusted) + max(color - vec3f(1.0), vec3f(0.0));
        color = mix(color, secondary_corrected, qualification);
      }
      case 192u: {
        let peak = max(color.r, max(color.g, color.b));
        if peak > effect.header.y {
          let excess = peak - effect.header.y;
          let rolloff = excess / (1.0 + excess * effect.header.w);
          let mapped = color * ((effect.header.y + rolloff) / max(peak, 0.000001));
          let saturation = mix(1.0, effect.p0.x, 1.0 - rolloff / excess);
          let recovered = mix(vec3f(luminance(mapped)), mapped, saturation);
          color = mix(color, recovered, effect.header.z * effect.p0.y);
        }
      }
      case 193u: {
        let level = luminance(color);
        let chroma = color - vec3f(level);
        let peak = max(abs(chroma.r), max(abs(chroma.g), abs(chroma.b)));
        let knee = min(effect.header.y, effect.header.z);
        if peak > knee {
          let span = max(effect.header.z - knee, 0.00001);
          let excess = peak - knee;
          let power = max(effect.header.w, 0.1);
          // Reciprocal branches avoid overflow while preserving a monotone shoulder.
          let ratio = min(span, excess) / max(span, excess);
          let compressed = knee + min(span, excess) / pow(1.0 + pow(ratio, power), 1.0 / power);
          let scale = compressed / peak;
          let anchor = select(0.0, level, effect.p0.x > 0.5);
          let result = vec3f(anchor) + (color - anchor) * scale;
          color = mix(color, max(result, vec3f(0.0)), effect.p0.y);
        }
      }
      case 194u: {
        let false_luminance = max(luminance(color), 0.000001);
        let exposure_position = clamp(
          log2(false_luminance / max(effect.header.z, 0.0001)) / (2.0 * max(effect.header.w, 0.1)) + 0.5,
          0.0,
          1.0,
        );
        let ire_position = clamp(false_luminance, 0.0, 1.0);
        let false_position = select(exposure_position, ire_position, effect.header.y > 0.5);
        var false_palette = vec3f(0.28, 0.0, 0.48);
        if false_position > 0.14 {
          false_palette = vec3f(0.0, 0.16, 0.95);
        }
        if false_position > 0.29 {
          false_palette = vec3f(0.0, 0.78, 0.38);
        }
        if false_position > 0.43 {
          false_palette = vec3f(0.46);
        }
        if false_position > 0.57 {
          false_palette = vec3f(0.95, 0.9, 0.05);
        }
        if false_position > 0.72 {
          false_palette = vec3f(1.0, 0.34, 0.02);
        }
        if false_position > 0.88 {
          false_palette = vec3f(0.96, 0.0, 0.04);
        }
        color = mix(color, false_palette, effect.p0.x);
      }
      case 195u: {
        let print_original = color;
        let print_density = vec3f(effect.header.y, effect.header.z, effect.header.w)
          + vec3f(effect.p0.x);
        var print_color = max(color * exp2(-print_density), vec3f(0.0));
        print_color = max((print_color - vec3f(0.5)) * effect.p0.y + vec3f(0.5), vec3f(0.0));
        print_color = vec3f(1.0) - exp(-print_color / max(effect.p0.z, 0.0001));
        color = mix(print_original, print_color, effect.p0.w);
      }

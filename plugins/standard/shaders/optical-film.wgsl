      case 101u: {
        let radius = effect.header.y;
        if radius > 0.0 {
          var blurred: vec4f;
          if effect.header.z > 0.5 {
            // Approximate repeated diagonal passes by adding their variances.
            // The pyramid provides the low-frequency input for the last four taps.
            let passes = clamp(round(effect.header.w), 1.0, 12.0);
            let spread = radius * 0.72 * sqrt(passes * 0.25);
            let offset = vec2f(spread * 0.5) / resolution;
            let diagonal = vec2f(offset.x, -offset.y);
            if spread <= 2.0 {
              blurred = (textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0)
                + textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0)
                + textureSampleLevel(hdr_scene, linear_sampler, uv + diagonal, 0.0)
                + textureSampleLevel(hdr_scene, linear_sampler, uv - diagonal, 0.0)) * 0.25;
            } else {
              let lod = clamp(log2(min(spread, radius * 0.72) / 3.0), 0.0, settings.program.z);
              blurred = (textureSampleLevel(blur_scene, linear_sampler, uv + offset, lod)
                + textureSampleLevel(blur_scene, linear_sampler, uv - offset, lod)
                + textureSampleLevel(blur_scene, linear_sampler, uv + diagonal, lod)
                + textureSampleLevel(blur_scene, linear_sampler, uv - diagonal, lod)) * 0.25;
            }
          } else {
            blurred = sample_blur_rgba(uv, radius);
            if effect.header.w < 0.5 {
              // Approximate the Gaussian integral over the finite frame for a transparent border.
              let distance = vec4f(uv, vec2f(1.0) - uv) * resolution.xyxy;
              let coverage = 1.0 / (1.0 + exp(distance * (-2.65 / radius)));
              let extent = max(coverage.xy + coverage.zw - vec2f(1.0), vec2f(0.0));
              blurred *= extent.x * extent.y;
            }
          }
          color = straight_rgb(blurred);
          alpha = blurred.a;
        }
      }
      case 102u: {
        let radius = max(effect.header.z, 0.0);
        var halo: vec3f;
        if settings.program.w > 0.5 && radius > 0.0 {
          halo = sample_masked_blur(uv, radius);
          if effect.p0.y != 0.0 {
            let direction = vec2f(max(effect.p0.y, 0.0), max(-effect.p0.y, 0.0));
            let step_uv = direction * radius / resolution;
            let near = sample_masked_blur(uv - step_uv, radius) + sample_masked_blur(uv + step_uv, radius);
            let far = sample_masked_blur(uv - 2.0 * step_uv, radius) + sample_masked_blur(uv + 2.0 * step_uv, radius);
            halo = (halo * 6.0 + near * 4.0 + far) * 0.0625;
          }
        } else {
          let source = sample_blur_rgba(uv, radius);
          let level = luminance(source.rgb);
          halo = source.rgb * max(level - effect.header.y, 0.0) / max(level, 0.0001);
        }
        halo *= effect.header.w;
        let coverage = clamp(max(halo.r, max(halo.g, halo.b)), 0.0, 1.0);
        var result = color * alpha;
        if effect.p0.x < 1.5 {
          result += halo * select(1.0, 1.0 - alpha, effect.p0.x > 0.5);
          alpha += coverage * (1.0 - alpha);
        } else {
          result = halo;
          alpha = coverage;
        }
        color = straight_rgb(vec4f(result, alpha));
      }
      case 103u: {
        if effect.header.y != 0.0 {
          let radial = length((uv - vec2f(0.5)) * resolution) * 2.0 / length(resolution);
          var falloff = 1.0;
          if effect.header.w > 0.0 { falloff = pow(min(radial, 1.0), effect.header.w); }
          let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
          let offset = direction * effect.header.y * falloff / resolution;
          color.r = straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0)).r;
          color.b = straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0)).b;
        }
      }
      case 104u: {
        color *= exp2(effect.header.w);
        color *= vec3f(
          1.0 + effect.header.y * 0.16,
          1.0 + effect.header.z * 0.08,
          1.0 - effect.header.y * 0.16,
        );
        color += effect.p1.x;
        color = (color - vec3f(effect.p0.y)) * effect.p0.x + vec3f(effect.p0.y);
        color *= effect.p1.z;
        let level = luminance(color);
        let chroma = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
        let saturation = effect.p0.z * (1.0 + effect.p0.w * (1.0 - clamp(chroma, 0.0, 1.0)));
        color = mix(vec3f(level), color, saturation);
        color = pow(max(color, vec3f(0.0)), vec3f(1.0 / max(effect.p1.y, 0.01)));
        color = mix(color, vec3f(level * 0.75 + 0.08), effect.p1.w);
        if effect.p2.x != 0.0 {
          let centered = uv * 2.0 - vec2f(1.0);
          color *= 1.0 - effect.p2.x * smoothstep(0.18, 1.2, dot(centered, centered));
        }
        if effect.p2.y != 0.0 {
          color += (hash(input.position.xy + vec2f(effect_time * 91.7)) - 0.5) * effect.p2.y;
        }
        if effect.p2.z > 0.0 {
          let bloom_sample = sample_blur_rgba(uv, max(effect.p2.z * 18.0, 0.5)).rgb;
          let bloom_level = luminance(bloom_sample);
          color += bloom_sample * max(bloom_level - 0.68, 0.0) * effect.p2.z;
        }
      }
      case 105u: {
        let strength = effect.header.z;
        if strength > 0.0 {
          var stock = color;
          if effect.p0.y > 0.0 {
            let weave = vec2f(sin(effect_time * 17.0), cos(effect_time * 13.0)) * effect.p0.y / resolution;
            let woven = textureSampleLevel(hdr_scene, linear_sampler, uv + weave, 0.0);
            stock = straight_rgb(woven);
            alpha = mix(alpha, woven.a, min(strength, 1.0));
          }
          if effect.header.y < 0.5 {
            stock = stock / (stock + vec3f(0.28));
          } else if effect.header.y < 1.5 {
            stock *= vec3f(1.18, 1.03, 0.86);
            stock = mix(vec3f(luminance(stock)), stock, 1.05);
          } else if effect.header.y < 2.5 {
            stock = (stock - vec3f(0.45)) * 1.18 + vec3f(0.45);
            stock = mix(vec3f(luminance(stock)), stock, 1.18);
          } else {
            stock = (stock - vec3f(0.38)) * 1.24 + vec3f(0.38);
            stock = mix(vec3f(luminance(stock)), stock, 0.65);
          }
          if effect.header.w != 0.0 {
            stock += (hash(input.position.yx + vec2f(effect_time * 127.0)) - 0.5) * effect.header.w;
          }
          if effect.p0.x > 0.0 {
            let halation = sample_blur_rgba(uv, max(effect.p0.x * 28.0, 0.5)).rgb;
            stock += vec3f(halation.r, halation.g * 0.25, 0.0)
              * max(luminance(halation) - 0.72, 0.0) * effect.p0.x;
          }
          color = mix(color, stock, strength);
        }
      }


      case 199u: {
        if effect.p1.z > 0.0 && any(abs(uv - vec2f(0.5)) > vec2f(0.5)) {
          alpha *= 1.0 - effect.p1.z;
        }
      }
      case 219u: {
        let upscale_original = color;
        let upscale_soft = sample_blur(uv, max(effect.header.y * 0.5, 0.5));
        let upscale_detail = color - upscale_soft;
        let upscale_gate = smoothstep(
          effect.header.w,
          effect.header.w + 0.02,
          luminance(abs(upscale_detail)),
        );
        color = mix(
          upscale_original,
          max(color + upscale_detail * effect.header.z * upscale_gate, vec3f(0.0)),
          effect.p0.x,
        );
      }
      case 220u: {
        let flicker_offset = vec2f(0.0, effect.header.y / resolution.y);
        let flicker_filtered = straight_rgb(textureSample(hdr_scene, linear_sampler, uv - flicker_offset)) * 0.25
          + color * 0.5
          + straight_rgb(textureSample(hdr_scene, linear_sampler, uv + flicker_offset)) * 0.25;
        color = mix(color, flicker_filtered, effect.header.z * effect.header.w);
      }
      case 221u: {
        let deband_original = color;
        let deband_soft = sample_blur(uv, effect.header.y);
        let deband_difference = abs(luminance(color) - luminance(deband_soft));
        let deband_mask = 1.0 - smoothstep(effect.header.z, effect.header.z + 0.01, deband_difference);
        let deband_dither = (hash(input.position.xy + vec2f(effect_time * 23.17)) - 0.5)
          * effect.header.w / 255.0;
        let debanded = mix(color, deband_soft, deband_mask) + vec3f(deband_dither);
        color = mix(deband_original, max(debanded, vec3f(0.0)), effect.p0.x);
      }
      case 222u: {
        let offset = vec2f(effect.header.y) / resolution;
        let x = vec2f(offset.x, 0.0);
        let y = vec2f(0.0, offset.y);
        let a = textureSampleLevel(hdr_scene, linear_sampler, uv + x, 0.0);
        let b = textureSampleLevel(hdr_scene, linear_sampler, uv - x, 0.0);
        let c = textureSampleLevel(hdr_scene, linear_sampler, uv + y, 0.0);
        let d = textureSampleLevel(hdr_scene, linear_sampler, uv - y, 0.0);
        let levels = vec4f(luminance(a.rgb), luminance(b.rgb), luminance(c.rgb), luminance(d.rgb))
          / max(vec4f(a.a, b.a, c.a, d.a), vec4f(0.00001));
        let weights = exp(-abs(levels - vec4f(luminance(color))) / max(effect.header.z, 0.0001));
        let center = vec4f(color * alpha, alpha);
        let filtered = straight_rgb(center + a * weights.x + b * weights.y + c * weights.z + d * weights.w);
        // Restore only residual contrast, bounded by the four neighbors already in registers.
        let detail = color - straight_rgb(center + a + b + c + d);
        let restored = clamp(filtered + detail * effect.p0.x, min(filtered, color), max(filtered, color));
        color = mix(color, restored, effect.header.w * effect.p0.y);
      }
      case 223u: {
        let clarity_original = color;
        let clarity_soft = sample_blur(uv, effect.header.y);
        let clarity_level = clamp(luminance(color), 0.0, 1.0);
        let clarity_midtone = pow(1.0 - abs(clarity_level * 2.0 - 1.0), max(0.1, 2.0 - effect.header.w));
        let clarity_result = max(color + (color - clarity_soft) * effect.header.z * clarity_midtone, vec3f(0.0));
        color = mix(clarity_original, clarity_result, effect.p0.x);
      }
      case 224u: {
        let local_original = color;
        let local_soft = sample_blur(uv, effect.header.y);
        let local_detail = color - local_soft;
        let local_gate = smoothstep(
          effect.header.w,
          effect.header.w + 0.02,
          luminance(abs(local_detail)),
        );
        let local_highlight_protection = 1.0 - smoothstep(0.65, 1.15, luminance(color)) * effect.p0.x;
        let local_result = max(
          color + local_detail * effect.header.z * local_gate * local_highlight_protection,
          vec3f(0.0),
        );
        color = mix(local_original, local_result, effect.p0.y);
      }
      case 225u: {
        let sharpen_original = color;
        var sharpen_soft: vec3f;
        if effect.p0.x > 0.5 && effect.p0.x < 1.5 {
          let sharpen_offset = vec2f(effect.header.y) / resolution;
          sharpen_soft = (
            straight_rgb(textureSample(hdr_scene, linear_sampler, uv + sharpen_offset))
              + straight_rgb(textureSample(hdr_scene, linear_sampler, uv - sharpen_offset))
              + straight_rgb(textureSample(hdr_scene, linear_sampler, uv + vec2f(sharpen_offset.x, -sharpen_offset.y)))
              + straight_rgb(textureSample(hdr_scene, linear_sampler, uv + vec2f(-sharpen_offset.x, sharpen_offset.y)))
          ) * 0.25;
        } else if effect.p0.x > 1.5 {
          let sharpen_direction = vec2f(cos(effect.p0.y), sin(effect.p0.y))
            * effect.header.y / resolution;
          sharpen_soft = (
            straight_rgb(textureSample(hdr_scene, linear_sampler, uv + sharpen_direction))
              + straight_rgb(textureSample(hdr_scene, linear_sampler, uv - sharpen_direction))
          ) * 0.5;
        } else {
          sharpen_soft = sample_blur(uv, effect.header.y);
        }
        let sharpen_detail = color - sharpen_soft;
        let sharpen_gate = smoothstep(
          effect.header.w,
          effect.header.w + 0.01,
          luminance(abs(sharpen_detail)),
        );
        let sharpen_result = max(color + sharpen_detail * effect.header.z * sharpen_gate, vec3f(0.0));
        color = mix(sharpen_original, sharpen_result, effect.p0.z);
      }
      case 226u: {
        // Unit-gain recombination is exactly the original, including at a soft alpha boundary.
        if effect.header.z < 1.5 || effect.header.w != 1.0 {
          let low = sample_blur(uv, effect.header.y);
          let high = color - low;
          var result = low;
          if effect.header.z > 1.5 {
            result = low + high * effect.header.w;
          } else if effect.header.z > 0.5 {
            result = high + vec3f(0.5);
          }
          color = mix(color, max(result, vec3f(0.0)), effect.p0.x);
        }
      }

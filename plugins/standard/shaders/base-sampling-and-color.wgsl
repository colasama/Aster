
      case 106u: {
        active_warp_mask = effect_mask_value(effect, input.uv, resolution);
      }
      case 107u: {
        active_warp_mask = 1.0;
      }
      default: {}
    }
    if active_warp_mask != 1.0 && code != 106u && code != 107u {
      uv = mix(uv_before_effect, uv, active_warp_mask);
    }
  }

  let exposure = settings.resolution_time_exposure.w;
  let contrast = settings.color.x;
  let saturation = settings.color.y;
  let temperature = settings.color.z;
  let tint = settings.color.w;
  let pivot = settings.grading.x;
  let lift = settings.grading.y;
  let gain = settings.grading.z;
  let glow = settings.optical.x;
  let threshold = settings.optical.y;
  let blur_radius = settings.optical.z;
  let chromatic = settings.optical.w;
  let pixel = vec2f(1.0) / resolution;
  let chromatic_offset = pixel * chromatic * (uv - vec2f(0.5));

  var base: vec4f;
  if mosaic_offset.x > 0.0 {
    let diagonal = vec2f(mosaic_offset.x, -mosaic_offset.y);
    base = (textureSampleLevel(hdr_scene, linear_sampler, uv + mosaic_offset, 0.0)
      + textureSampleLevel(hdr_scene, linear_sampler, uv - mosaic_offset, 0.0)
      + textureSampleLevel(hdr_scene, linear_sampler, uv + diagonal, 0.0)
      + textureSampleLevel(hdr_scene, linear_sampler, uv - diagonal, 0.0)) * 0.25;
  } else {
    base = textureSampleLevel(hdr_scene, linear_sampler, uv, 0.0);
  }
  var alpha = base.a;
  let linear_output = settings.program.y > 0.5;
  var color = base.rgb;
  if chromatic == 0.0 && blur_radius == 0.0 && glow == 0.0 {
    if alpha > 0.00001 {
      color /= alpha;
    }
  } else {
    color = vec3f(
      textureSample(hdr_scene, linear_sampler, uv + chromatic_offset).r,
      base.g,
      textureSample(hdr_scene, linear_sampler, uv - chromatic_offset).b,
    );
    if alpha > 0.00001 {
      color /= alpha;
    }
    let blurred = sample_blur(uv, blur_radius);
    let blur_mix = smoothstep(0.0, 1.0, blur_radius / 8.0);
    color = mix(color, blurred, blur_mix);
    let blurred_luminance = luminance(blurred);
    let highlight = max(blurred_luminance - threshold, 0.0) / max(blurred_luminance, 0.0001);
    color += blurred * highlight * glow;
  }

  if exposure != 0.0 || any(settings.color != vec4f(1.0, 1.0, 0.0, 0.0))
    || lift != 0.0 || gain != 1.0 || settings.finish.z != 1.0 || settings.finish.w != 0.0 {
    color *= exp2(exposure);
    color *= vec3f(1.0 + temperature * 0.16, 1.0 + tint * 0.08, 1.0 - temperature * 0.16);
    color += lift;
    color = (color - vec3f(pivot)) * contrast + vec3f(pivot);
    color *= gain;
    let gray = luminance(color);
    color = mix(vec3f(gray), color, saturation);
    color = pow(max(color, vec3f(0.0)), vec3f(1.0 / settings.finish.z));
    color = mix(color, vec3f(gray * 0.75 + 0.08), settings.finish.w);
  }

  var effect_time = time;
  var active_pixel_mask = 1.0;
  for (var index = 0u; index < 64u; index += 1u) {
    if (index >= effect_count) { break; }
    let effect = effect_ops[index];
    let code = u32(effect.header.x + 0.5);
    let color_before_effect = color;
    let alpha_before_effect = alpha;
    switch code {
      case 2u: {
        let levels = max(effect.header.y, 2.0);
        color = floor(clamp(color, vec3f(0.0), vec3f(1.0)) * (levels - 1.0) + 0.5) / (levels - 1.0);
      }
      case 3u: {
        let mapped = mix(effect.header.yzw, effect.p0.yzw, clamp(luminance(color), 0.0, 1.0));
        color = mix(color, mapped, effect.p0.x);
      }
      case 4u: {
        let red = dot(color, vec3f(effect.header.y, effect.p0.yz));
        let green = dot(color, vec3f(effect.p0.w, effect.header.z, effect.p1.x));
        let blue = dot(color, vec3f(effect.p1.yz, effect.header.w));
        color = vec3f(red, green, blue);
        color = mix(color, vec3f(luminance(color)), effect.p0.x);
      }
      case 8u: {
        // Four bilinear samples at the corners of a half-texel square
        // give the two separable Sobel responses at unit pixel spacing.
        let d = pixel * 0.5;
        let e = vec2f(d.x, -d.y);
        let a = luminance(textureSampleLevel(hdr_scene, linear_sampler, uv + d, 0.0).rgb);
        let b = luminance(textureSampleLevel(hdr_scene, linear_sampler, uv - d, 0.0).rgb);
        let c = luminance(textureSampleLevel(hdr_scene, linear_sampler, uv + e, 0.0).rgb);
        let f = luminance(textureSampleLevel(hdr_scene, linear_sampler, uv - e, 0.0).rgb);
        let edge = clamp(length(vec2f(a - b + c - f, a - b - c + f)) * 4.0, 0.0, 1.0);
        color = mix(vec3f(mix(edge, 1.0 - edge, effect.header.y)), color, effect.header.z);
      }
      case 9u: {
        let direction = vec2f(cos(effect.header.y), sin(effect.header.y));
        let offset = direction * effect.header.z / resolution;
        let relief = luminance(textureSample(hdr_scene, linear_sampler, uv + offset).rgb)
          - luminance(textureSample(hdr_scene, linear_sampler, uv - offset).rgb);
        let embossed = vec3f(0.5 + relief * effect.header.w);
        color = mix(embossed, color, effect.p0.x);
      }
      case 10u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let span = dot(resolution, abs(direction));
        let coordinate = dot((uv - vec2f(0.5)) * resolution, direction) / span + 0.5;
        var edge = effect.header.y;
        if abs(effect.p0.x) > 0.00001 {
          let tangent = vec2f(-direction.y, direction.x);
          let phase = dot(uv * resolution, tangent) / max(effect.p0.y, 1.0) * 6.283185
            + effect.p0.z + effect_time * effect.p0.w;
          let available = max(0.0, min(edge, 1.0 - edge));
          edge += clamp(effect.p0.x / span, -available, available) * sin(phase);
        }
        alpha *= 1.0 - wipe_keep(coordinate, edge, effect.header.w / span);
      }
      case 11u: {
        alpha *= 1.0 - angular_wipe(uv, resolution, effect);
      }
      case 12u: {
        let level = luminance(color);
        let balance = clamp(level + effect.p0.y * 0.25, 0.0, 1.0);
        let shadow = hue_color(effect.header.y) * color * effect.header.z;
        let highlight_color = hue_color(effect.header.w) * color * effect.p0.x;
        color += mix(shadow, highlight_color, balance);
      }
      case 13u: {
        let cell = vec2u(floor(input.position.xy / max(effect.header.y, 1.0)));
        let generated = select(effect.p0.xyz, effect.p1.xyz, ((cell.x ^ cell.y) & 1u) != 0u);
        color = mix(color, generated, effect.header.z);
      }
      case 14u: {
        let spacing = max(effect.header.yz, vec2f(1.0));
        let offset = fract(input.position.xy / spacing) * spacing;
        let line = clamp(effect.header.w + 0.5 - min(offset.x, offset.y), 0.0, 1.0);
        color = mix(color, effect.p0.xyz, line);
      }
      case 15u: {
        let top = mix(effect.header.yzw, effect.p0.yzw, uv.x);
        let bottom = mix(effect.p1.yzw, effect.p2.yzw, uv.x);
        color = mix(color, mix(top, bottom, uv.y), effect.p0.x);
      }
      case 16u: {
        let phase = effect.p0.y + effect_time * 0.08;
        var position = input.position.xy / max(effect.header.w, 1.0) + phase;
        let complexity = clamp(effect.p0.x, 1.0, 12.0);
        var amplitude = 1.0;
        var sum = 0.0;
        var weight = 0.0;
        for (var octave = 0u; octave < u32(ceil(complexity)); octave += 1u) {
          let gain = min(1.0, complexity - f32(octave)) * amplitude;
          var sample_value = value_noise(position);
          if effect.p0.z > 1.5 {
            position += vec2f(sample_value, -sample_value) * 0.75;
          } else if effect.p0.z > 0.5 {
            sample_value = abs(2.0 * sample_value - 1.0);
          }
          sum += sample_value * gain;
          weight += gain;
          position *= 2.03;
          amplitude *= 0.5;
        }
        let generated = (sum / weight - 0.5) * effect.header.y + 0.5 + effect.header.z;
        color = vec3f(clamp(generated, 0.0, 1.0));
      }
      case 17u: {
        let low = sample_blur(uv, effect.header.z);
        let detail = color - low;
        let mask = step(effect.header.w, abs(luminance(detail)));
        color += detail * effect.header.y * mask;
      }
      case 18u: {
        if effect.header.y > 0.0 {
          let direction = vec2f(cos(effect.header.z), sin(effect.header.z)) * effect.header.y / resolution;
          let total = textureSampleLevel(hdr_scene, linear_sampler, uv - direction, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv - direction * 0.5, 0.0)
            + vec4f(color * alpha, alpha)
            + textureSampleLevel(hdr_scene, linear_sampler, uv + direction * 0.5, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv + direction, 0.0);
          color = straight_rgb(total);
          alpha = total.a * 0.2;
        }
      }
      case 19u: {
        if effect.header.y != 0.0 {
          let delta = uv - vec2f(0.5);
          var total = vec4f(color * alpha, alpha);
          if effect.header.z > 0.5 {
            let step_uv = delta * (effect.header.y * 0.25);
            for (var i = 1u; i <= 4u; i += 1u) {
              total += textureSampleLevel(hdr_scene, linear_sampler, uv - step_uv * f32(i), 0.0);
            }
          } else {
            let angle = effect.header.y * 0.25;
            let c = cos(angle);
            let s = sin(angle);
            let spin = mat2x2f(c, s, -s, c);
            var offset = delta * resolution;
            for (var i = 1u; i <= 4u; i += 1u) {
              offset = spin * offset;
              total += textureSampleLevel(hdr_scene, linear_sampler, vec2f(0.5) + offset / resolution, 0.0);
            }
          }
          color = straight_rgb(total);
          alpha = total.a * 0.2;
        }
      }
      case 20u: {
        let distance = length(color - effect.header.yzw);
        let keep = smoothstep(effect.p0.x, effect.p0.x + max(effect.p0.y, 0.0001), distance);
        let key_chroma = effect.header.yzw - luminance(effect.header.yzw);
        let projection = max(dot(color - luminance(color), key_chroma), 0.0)
          / max(dot(key_chroma, key_chroma), 0.00001);
        color = max(color - key_chroma * projection * (1.0 - keep) * effect.p0.z, vec3f(0.0));
        alpha *= keep;
      }
      case 21u: {
        let level = luminance(color);
        let softness = max(effect.header.w, 0.00001);
        let darker_keep = smoothstep(effect.header.z - softness, effect.header.z + softness, level);
        alpha *= select(darker_keep, 1.0 - darker_keep, effect.header.y > 0.5);
      }
      case 22u: {
        let blue = effect.header.y > 0.5;
        let key_channel = select(color.g, color.b, blue);
        let secondary = select(color.b, color.g, blue);
        let reference = mix(max(color.r, secondary), 0.5 * (color.r + secondary), effect.header.w);
        let spill = clamp((key_channel - reference) * effect.header.z, 0.0, max(key_channel, 0.0));
        color -= select(vec3f(0.0, spill, 0.0), vec3f(0.0, 0.0, spill), blue);
      }
      case 23u: {
        let level = luminance(color);
        let shadow = 1.0 - smoothstep(0.0, 0.5, level);
        let highlight = smoothstep(0.5, 1.0, level);
        let weights = vec3f(shadow, 1.0 - shadow - highlight, highlight);
        let shift = dot(effect.header.yzw, weights);
        color = max(color + vec3f(shift, 0.0, -shift), vec3f(0.0));
        if effect.p0.x > 0.5 {
          color *= level / max(luminance(color), 0.000001);
        }
      }
      case 24u: {
        let inside = all(abs(uv - vec2f(0.5)) <= vec2f(0.5)) && effect.header.w > 0.0;
        alpha = select(0.0, alpha, inside);
        if any(effect.p1 != vec4f(0.0)) && effect.header.w > 0.0 {
          let motion = mat2x2f(effect.p1.x, effect.p1.y, -effect.p1.y, effect.p1.x);
          let span = motion * ((input.uv - vec2f(0.5)) * resolution) + effect.p1.zw;
          let pairs = u32(clamp(ceil(length(span)), 1.0, 8.0));
          let increment = span / (resolution * (f32(pairs) + 0.5));
          var sum = vec4f(color * alpha, alpha);
          for (var i = 1u; i <= pairs; i += 1u) {
            let offset = increment * f32(i);
            let a = uv - offset;
            let b = uv + offset;
            if all(abs(a - vec2f(0.5)) <= vec2f(0.5)) {
              sum += textureSampleLevel(hdr_scene, linear_sampler, a, 0.0);
            }
            if all(abs(b - vec2f(0.5)) <= vec2f(0.5)) {
              sum += textureSampleLevel(hdr_scene, linear_sampler, b, 0.0);
            }
          }
          color = straight_rgb(sum);
          alpha = sum.a / (2.0 * f32(pairs) + 1.0);
        }
      }
      case 27u: {
        let normalized = clamp((color - effect.header.y) / max(effect.header.z - effect.header.y, 0.0001), vec3f(0.0), vec3f(1.0));
        color = mix(vec3f(effect.p0.x), vec3f(effect.p0.y), pow(normalized, vec3f(1.0 / effect.header.w)));
      }
      case 28u: {
        // A smooth three-point correction per channel, with linear HDR continuation.
        let t = clamp(color, vec3f(0.0), vec3f(1.0));
        let shadow = effect.header.y + effect.p0.xyz;
        let middle = effect.header.z + vec3f(effect.p0.w, effect.p1.xy);
        let highlight = effect.header.w + vec3f(effect.p1.zw, effect.p2.x);
        let window = t * (1.0 - t);
        color += window * (mix(shadow, highlight, t) * 2.0 + middle * 4.0 * window);
      }
      case 29u: {
        if effect.header.y > 0.0 {
          let offset = vec2f(effect.header.y) / resolution;
          let upper = effect.header.z < 0.5;
          let use_alpha = effect.header.w > 0.5;
          var result = vec4f(color, alpha);
          // Include the center so dilation never removes isolated highlights.
          for (var i = 0u; i < 8u; i++) {
            let d = array<vec2f, 8>(
              vec2f(-1, 0), vec2f(1, 0), vec2f(0, -1), vec2f(0, 1),
              vec2f(-1,-1), vec2f(1,-1), vec2f(-1,1), vec2f(1,1),
            )[i];
            let tap = textureSampleLevel(hdr_scene, linear_sampler, uv + d * offset, 0.0);
            let value = vec4f(straight_rgb(tap), tap.a);
            if use_alpha {
              if select((value.a < result.a), (value.a > result.a), upper) { result = value; }
            } else {
              result = select(min(result, value), max(result, value), upper);
            }
          }
          if use_alpha {
            if alpha <= 0.00001 { color = result.rgb; }
            alpha = result.a;
          } else {
            color = result.rgb;
          }
        }
      }
      case 30u: {
        // Scene evaluation already snapped the local clock in f64.
        if effect.header.z > 0.5 {
          effect_time = effect.header.w;
        } else {
          let rate = max(effect.header.y, 1.0);
          effect_time = floor(effect_time * rate) / rate;
        }
      }
      case 31u: {
        color = hue_rotate(color, effect.header.y);
        let level = luminance(color);
        color = mix(vec3f(level), color, effect.header.z) + effect.header.w;
      }

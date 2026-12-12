      case 32u: {
        let domain_min = vec3f(effect.header.w, effect.p0.x, effect.p0.y);
        let domain_max = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
        let coordinate = clamp((color - domain_min) / max(domain_max - domain_min, vec3f(0.0001)), vec3f(0.0), vec3f(1.0));
        var graded: vec3f;
        if effect.header.z > 0.5 {
          graded = sample_lut_tetrahedral(coordinate);
        } else {
          // Address the first and last texel centers even for a 2x2x2 identity LUT.
          let size = vec3f(textureDimensions(lut_texture, 0));
          let texel = (coordinate * (size - vec3f(1.0)) + 0.5) / size;
          graded = textureSampleLevel(lut_texture, lut_sampler, texel, 0.0).rgb;
        }
        color = mix(color, graded, effect.header.y);
      }
      case 33u: {
        let radius = effect.header.y;
        if radius > 0.0 {
          let offset = vec2f(radius) / resolution;
          let x = vec2f(offset.x, 0.0);
          let y = vec2f(0.0, offset.y);
          let a = textureSampleLevel(hdr_scene, linear_sampler, uv + x, 0.0);
          let b = textureSampleLevel(hdr_scene, linear_sampler, uv - x, 0.0);
          let c = textureSampleLevel(hdr_scene, linear_sampler, uv + y, 0.0);
          let d = textureSampleLevel(hdr_scene, linear_sampler, uv - y, 0.0);
          let levels = vec4f(luminance(a.rgb), luminance(b.rgb), luminance(c.rgb), luminance(d.rgb))
            / max(vec4f(a.a, b.a, c.a, d.a), vec4f(0.00001));
          let weights = exp(-abs(levels - vec4f(luminance(color))) / max(effect.header.z, 0.0001));
          let sum = a * weights.x + b * weights.y + c * weights.z + d * weights.w;
          color = straight_rgb(vec4f(color * alpha, alpha) + sum);
        }
      }
      case 34u: {
        let count = u32(clamp(round(effect.header.z), 1.0, 128.0));
        let moving = any(effect.p0.yzw != vec3f(0.0)) || any(effect.p1.xyz != vec3f(0.0));
        var echo = vec4f(color * alpha, alpha);
        var weight = effect.header.w;
        for (var i = 1u; i <= count; i++) {
          if weight <= 0.0 || (effect.p0.x > 2.5 && echo.a >= 1.0) { break; }
          var tap = vec4f(color * alpha, alpha);
          if moving {
            tap = translated_sample(uv, effect, f32(i) / f32(count), resolution);
          }
          let contribution = min(tap.rgb * weight, vec3f(65504.0));
          let coverage = min(tap.a * weight, 1.0);
          if effect.p0.x < 0.5 {
            echo = min(echo + vec4f(contribution, coverage), vec4f(65504.0, 65504.0, 65504.0, 1.0));
          } else if effect.p0.x < 1.5 {
            echo = max(echo, vec4f(contribution, coverage));
          } else if effect.p0.x < 2.5 {
            let layer = vec4f(contribution, coverage);
            echo += layer * (vec4f(1.0) - min(echo, vec4f(1.0)));
          } else {
            echo += vec4f(contribution, coverage) * (1.0 - echo.a);
          }
          weight = min(weight * effect.header.w, 65504.0);
        }
        alpha = echo.a;
        color = min(echo.rgb / max(alpha, 0.00001), vec3f(65504.0));
      }
      case 35u: {
        let moving = any(effect.p0.yzw != vec3f(0.0)) || any(effect.p1.xyz != vec3f(0.0));
        if moving && effect.header.w > 0.0 {
          let count = u32(clamp(round(effect.header.y), 2.0, 64.0));
          var trail = vec4f(color * alpha, alpha);
          var total = 1.0;
          var weight = effect.header.w;
          for (var i = 1u; i < count; i++) {
            let tap = translated_sample(uv, effect, f32(i) / f32(count - 1u), resolution);
            trail += tap * weight;
            total += weight;
            weight *= effect.header.w;
          }
          color = trail.rgb / max(trail.a, 0.00001);
          alpha = trail.a / total;
        }
      }
      case 36u: {
        // Three age cohorts keep the lookup local even at high speed. Every cohort
        // advects a separate seeded lattice and reseeds when it fades to zero.
        if effect.header.y > 0.0 {
          let life = max(effect.header.z, 0.01);
          let unit = min(resolution.x, resolution.y) / 1080.0;
          let spacing = max(4.0, 90.0 / sqrt(effect.header.y * life)) * unit;
          let radius = min(spacing * 0.3, 3.5 * unit);
          var field = 0.0;
          for (var i = 0u; i < 3u; i += 1u) {
            let clock = effect_time / life + f32(i) / 3.0;
            let progress = fract(clock);
            let age = progress * life;
            let seed = vec2f(effect.p0.y + f32(i) * 61.0, floor(clock));
            let angle = (f32(i) + hash(seed)) * 2.094395;
            let velocity = vec2f(cos(angle), sin(angle)) * effect.header.w * 42.0;
            let motion = velocity * age + vec2f(0.0, 60.0 * effect.p0.x * age * age);
            let point = (input.position.xy - motion * unit) / spacing;
            let cell = floor(point) + seed;
            let random = vec2f(hash(cell), hash(cell + vec2f(17.0, 89.0)));
            let delta = (fract(point) - 0.5) * spacing - (random - 0.5) * (spacing - 2.0 * radius);
            let disk = 1.0 - smoothstep(0.0, radius * radius, dot(delta, delta));
            field += disk * smoothstep(0.0, 0.06, progress) * (1.0 - progress);
          }
          color += vec3f(0.35, 0.65, 1.0) * field;
          alpha = max(alpha, min(field, 1.0));
        }
      }
      case 37u: {
        color = mix(color, effect.header.yzw, effect.p0.x);
      }
      case 38u: {
        var inverted = vec3f(1.0) - color;
        if effect.header.y > 0.5 && effect.header.y < 1.5 { inverted = vec3f(1.0 - color.r, color.g, color.b); }
        if effect.header.y > 1.5 && effect.header.y < 2.5 { inverted = vec3f(color.r, 1.0 - color.g, color.b); }
        if effect.header.y > 2.5 { inverted = vec3f(color.r, color.g, 1.0 - color.b); }
        color = mix(color, inverted, effect.header.z);
      }
      case 39u: {
        let feather = max(effect.header.z, 0.000001);
        let value = smoothstep(effect.header.y - feather, effect.header.y + feather, luminance(color));
        color = vec3f(value);
      }
      case 40u: {
        let monochrome = hash(input.position.xy + vec2f(effect_time * 113.0)) - 0.5;
        let colored = vec3f(
          monochrome,
          hash(input.position.yx + vec2f(effect_time * 157.0, 19.0)) - 0.5,
          hash(input.position.xy + vec2f(47.0, effect_time * 193.0)) - 0.5,
        );
        color += select(vec3f(monochrome), colored, effect.header.z > 0.5) * effect.header.y;
      }
      case 43u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let coordinate = dot(input.position.xy, direction);
        let stripe = fract(coordinate / max(effect.header.w, 1.0));
        let feather = effect.p0.x / max(effect.header.w, 1.0);
        alpha *= wipe_keep(stripe, effect.header.y, feather);
      }
      case 44u: {
        let direction = vec2f(cos(effect.p0.x), sin(effect.p0.x));
        let ramp = dot((uv - vec2f(0.5)) * resolution, direction) / dot(resolution, abs(direction)) + 0.5;
        let gradient = mix(effect.header.yzw, effect.p0.yzw, ramp);
        color = mix(color, gradient, effect.p1.x);
      }
      case 45u: {
        let direction = vec2f(cos(effect.p0.y),sin(effect.p0.y));
        let shadow_uv = uv-direction*effect.p0.z/resolution;
        let field = style_alpha_field(shadow_uv,effect.p0.w,effect.p1.x,resolution);
        let result = style_under(color,alpha,effect.header.yzw,field*effect.p0.x);
        color = result.rgb;
        alpha = result.a;
      }
      case 46u: {
        let level = clamp(luminance(color), 0.0, 1.0);
        let lower = mix(effect.header.yzw, effect.p0.xyz, smoothstep(0.0, 0.5, level));
        let upper = mix(effect.p0.xyz, vec3f(effect.p0.w, effect.p1.x, effect.p1.y), smoothstep(0.5, 1.0, level));
        color = mix(color, select(lower, upper, level > 0.5), effect.p1.z);
      }
      case 48u: {
        let monochrome = dot(color, effect.header.yzw);
        let tinted = vec3f(monochrome) * effect.p0.yzw;
        color = select(vec3f(monochrome), tinted, effect.p0.x > 0.5);
      }
      case 49u: {
        let phase = fract(luminance(color) + effect.header.y / 6.283185);
        var palette = hue_color(phase * 6.283185);
        if effect.header.z > 0.5 && effect.header.z < 1.5 {
          palette = vec3f(
            smoothstep(0.0, 0.55, phase),
            smoothstep(0.18, 0.72, phase) * (1.0 - smoothstep(0.72, 1.0, phase)),
            smoothstep(0.72, 1.0, phase) * 0.35,
          );
        } else if effect.header.z > 1.5 {
          palette = mix(vec3f(0.01, 0.08, 0.22), vec3f(0.12, 0.9, 1.0), smoothstep(0.0, 1.0, phase));
        }
        palette = mix(vec3f(luminance(palette)), palette, effect.header.w);
        color = mix(color, palette, effect.p0.x);
      }
      case 50u: {
        let center = vec2f(effect.header.y, effect.header.z);
        let normal = vec2f(-sin(effect.header.w), cos(effect.header.w));
        let distance = abs(dot((uv - center) * resolution, normal));
        let band = pow(clamp(1.0 - distance / max(effect.p0.x, 1.0), 0.0, 1.0), max(effect.p0.z, 0.1));
        color += effect.p1.xyz * band * effect.p0.y * effect.p0.w;
      }
      case 52u: {
        let direction = vec2f(cos(effect.header.y), sin(effect.header.y));
        let offset = direction * max(effect.header.z, 0.25) / resolution;
        let forward = textureSample(hdr_scene, linear_sampler, uv + offset).a;
        let backward = textureSample(hdr_scene, linear_sampler, uv - offset).a;
        let edge = (backward - forward) * effect.header.w;
        let beveled = color
          + effect.p0.yzw * max(edge, 0.0)
          - (vec3f(1.0) - effect.p1.xyz) * max(-edge, 0.0);
        color = mix(color, beveled, effect.p0.x);
      }
      case 53u: {
        let offset = vec2f(max(effect.header.y, 0.25)) / resolution;
        let left = luminance(textureSample(hdr_scene, linear_sampler, uv - vec2f(offset.x, 0.0)).rgb);
        let right = luminance(textureSample(hdr_scene, linear_sampler, uv + vec2f(offset.x, 0.0)).rgb);
        let up = luminance(textureSample(hdr_scene, linear_sampler, uv - vec2f(0.0, offset.y)).rgb);
        let down = luminance(textureSample(hdr_scene, linear_sampler, uv + vec2f(0.0, offset.y)).rgb);
        let normal = normalize(vec3f((left - right) * effect.header.z, (up - down) * effect.header.z, 1.0));
        let light = normalize(vec3f(cos(effect.p0.x), sin(effect.p0.x), max(effect.p0.y, 0.05)));
        let refracted = straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv + normal.xy * effect.header.w / resolution, 0.0));
        let diffuse = max(dot(normal, light), 0.0);
        let specular = pow(diffuse, 24.0) * 0.8;
        let glass = refracted * (0.42 + diffuse * 0.72) + vec3f(specular);
        color = mix(color, glass, effect.p0.z);
      }
      case 54u: {
        let offset = vec2f(1.0) / resolution;
        let horizontal = luminance(textureSample(hdr_scene, linear_sampler, uv + vec2f(offset.x, 0.0)).rgb)
          - luminance(textureSample(hdr_scene, linear_sampler, uv - vec2f(offset.x, 0.0)).rgb);
        let vertical = luminance(textureSample(hdr_scene, linear_sampler, uv + vec2f(0.0, offset.y)).rgb)
          - luminance(textureSample(hdr_scene, linear_sampler, uv - vec2f(0.0, offset.y)).rgb);
        let levels = max(effect.header.z, 2.0);
        let posterized = floor(clamp(color, vec3f(0.0), vec3f(1.0)) * (levels - 1.0) + 0.5) / (levels - 1.0);
        let ink = smoothstep(effect.header.y, effect.header.y + effect.header.w, length(vec2f(horizontal, vertical)));
        color = mix(color, posterized * (1.0 - ink), effect.p0.x);
      }
      case 55u: {
        let solarized = select(color, max(vec3f(0.0), vec3f(1.0) - color), color > vec3f(effect.header.y));
        color = mix(color, solarized, effect.header.z);
      }
      case 56u: {
        let radius = abs(effect.header.y) + effect.header.z;
        if effect.header.y != 0.0 {
          let neighbors = matte_neighbors(uv, radius);
          let shifted = matte_shift(alpha, neighbors, -effect.header.y / radius);
          if shifted > alpha {
            color = mix(neighbors.foreground, color, alpha / max(shifted, 0.00001));
          }
          alpha = shifted;
        }
      }
      case 57u: {
        let radius = max(effect.header.y, 0.0);
        if radius > 0.0 {
          // Bilinear quadrants integrate a uniform 3x3 box at radius one.
          let offset = vec2f(radius * (2.0 / 3.0)) / resolution;
          let diagonal = vec2f(offset.x, -offset.y);
          var total: vec4f;
          if radius <= 2.0 {
            total = textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0)
              + textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0)
              + textureSampleLevel(hdr_scene, linear_sampler, uv + diagonal, 0.0)
              + textureSampleLevel(hdr_scene, linear_sampler, uv - diagonal, 0.0);
          } else {
            let lod = clamp(log2(radius / 3.0), 0.0, settings.program.z);
            total = textureSampleLevel(blur_scene, linear_sampler, uv + offset, lod)
              + textureSampleLevel(blur_scene, linear_sampler, uv - offset, lod)
              + textureSampleLevel(blur_scene, linear_sampler, uv + diagonal, lod)
              + textureSampleLevel(blur_scene, linear_sampler, uv - diagonal, lod);
          }
          color = straight_rgb(total);
          alpha = total.a * 0.25;
        }
      }
      case 58u: {
        let radius = effect.header.y;
        if radius > 0.0 {
          let lod = clamp(log2(radius / 3.0), 0.0, settings.program.z);
          var direction = vec2f(cos(effect.header.z), sin(effect.header.z)) * (radius * 0.5);
          var sum = vec4f(0.0);
          var weight = 0.0;
          // Opposite pairs keep the aperture centroid fixed when rotating or animating radius.
          for (var i = 0u; i < 4u; i += 1u) {
            let offset = direction * sqrt(f32(i) + 0.5) / resolution;
            direction = BOKEH_ROTATION * direction;
            var a: vec4f;
            var b: vec4f;
            if radius <= 2.0 {
              a = textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0);
              b = textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0);
            } else {
              a = textureSampleLevel(blur_scene, linear_sampler, uv + offset, lod);
              b = textureSampleLevel(blur_scene, linear_sampler, uv - offset, lod);
            }
            let levels = vec2f(luminance(a.rgb), luminance(b.rgb)) / max(vec2f(a.a, b.a), vec2f(0.00001));
            let highlight = vec2f(1.0) + max(levels - vec2f(effect.header.w), vec2f(0.0)) * effect.p0.x;
            sum += a * highlight.x + b * highlight.y;
            weight += highlight.x + highlight.y;
          }
          color = straight_rgb(sum);
          alpha = sum.a / max(weight, 0.0001);
        }
      }
      case 59u: {
        let distance = length(color - effect.header.yzw);
        let selection = 1.0 - smoothstep(effect.p0.x, effect.p0.x + effect.p0.y + 0.0001, distance);
        var replacement = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
        if effect.p1.y > 0.5 {
          replacement *= luminance(color) / max(luminance(replacement), 0.0001);
        }
        color = mix(color, replacement, selection);
      }
      case 60u: {
        let distance = length(color - effect.header.yzw);
        let selection = 1.0 - smoothstep(effect.p0.x, effect.p0.x + effect.p0.y + 0.0001, distance);
        let isolated = mix(vec3f(luminance(color)), color, selection);
        color = mix(color, isolated, effect.p0.z);
      }
      case 61u: {
        let level = luminance(color);
        let feather = max(effect.header.w, 0.000001);
        var matte = smoothstep(effect.header.y - feather, effect.header.y + feather, level);
        matte *= 1.0 - smoothstep(effect.header.z - feather, effect.header.z + feather, level);
        matte = select(matte, 1.0 - matte, effect.p0.x > 0.5);
        alpha *= matte;
      }
      case 62u: {
        if alpha > 0.0 && effect.header.y > 0.0 {
          let position = input.position.xy / max(effect.header.z, 1.0) + (effect.p0.x + effect_time * 0.08);
          var roughness = 0.0;
          var weight = 0.5;
          var p = position;
          for (var i = 0u; i < min(u32(round(effect.header.w)), 5u); i += 1u) {
            roughness += (value_noise(p) - 0.5) * weight;
            weight *= 0.5;
            p *= 2.03;
          }
          let offset = vec2f(effect.header.y) / resolution;
          let matte = min(
            min(style_alpha_at(uv + vec2f(offset.x, 0.0)), style_alpha_at(uv - vec2f(offset.x, 0.0))),
            min(style_alpha_at(uv + vec2f(0.0, offset.y)), style_alpha_at(uv - vec2f(0.0, offset.y)))
          );
          let width = max(0.001, 0.5 * (1.0 - effect.p0.y));
          alpha = mix(alpha, min(alpha, matte), smoothstep(-width, width, roughness));
        }
      }
      case 63u: {
        let center = vec2f(effect.header.y, effect.header.z);
        let direction = normalize((uv - center) * resolution + vec2f(0.0001));
        let ray = direction * effect.header.w / resolution;
        var burst = vec3f(0.0);
        for (var burst_index = 1u; burst_index <= 5u; burst_index += 1u) {
          burst += textureSample(hdr_scene, linear_sampler, uv - ray * f32(burst_index) * 0.2).rgb;
        }
        burst = max(burst * 0.2 - color * 0.35, vec3f(0.0));
        let burst_color = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
        color = mix(color, color + burst * burst_color * effect.p0.x, effect.p0.y);
      }
      case 64u: {
        let delta = (uv - effect.header.yz) * resolution;
        let shadow_uv = uv - delta / max(length(delta), 0.0001) * effect.header.w / resolution;
        let field = style_alpha_field(shadow_uv, effect.p0.y, 0.0, resolution);
        let shadow_color = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
        let result = style_under(color, alpha, shadow_color, field * effect.p0.x);
        color = result.rgb;
        alpha = result.a;
      }

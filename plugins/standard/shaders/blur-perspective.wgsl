      case 116u: {
        // Reuse any matching channel radius, including alpha.
        let radii = vec4f(effect.header.yzw, effect.p0.x);
        var red = vec4f(color * alpha, alpha);
        if radii.x > 0.0 {
          red = sample_blur_rgba(uv, radii.x);
          color.r = straight_rgb(red).r;
        }
        var green = red;
        if radii.y > 0.0 {
          if radii.y != radii.x { green = sample_blur_rgba(uv, radii.y); }
          color.g = straight_rgb(green).g;
        }
        var blue = red;
        if radii.z > 0.0 {
          if radii.z == radii.y {
            blue = green;
          } else if radii.z != radii.x {
            blue = sample_blur_rgba(uv, radii.z);
          }
          color.b = straight_rgb(blue).b;
        }
        if radii.w > 0.0 {
          if radii.w == radii.x {
            alpha = red.a;
          } else if radii.w == radii.y {
            alpha = green.a;
          } else if radii.w == radii.z {
            alpha = blue.a;
          } else {
            alpha = sample_blur_rgba(uv, radii.w).a;
          }
        }
      }
      case 117u: {
        let original = vec4f(color * alpha, alpha);
        var cross = original * 0.4;
        let offset = effect.header.yz / resolution;
        if offset.x > 0.0 {
          let x = vec2f(offset.x, 0.0);
          cross += (textureSampleLevel(hdr_scene, linear_sampler, uv + x, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv - x, 0.0)) * 0.15;
        } else {
          cross += original * 0.3;
        }
        if offset.y > 0.0 {
          let y = vec2f(0.0, offset.y);
          cross += (textureSampleLevel(hdr_scene, linear_sampler, uv + y, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv - y, 0.0)) * 0.15;
        } else {
          cross += original * 0.3;
        }
        let result = mix(original, cross, effect.header.w);
        color = straight_rgb(result);
        alpha = result.a;
      }
      case 118u: {
        let original = color;
        let soft = sample_blur_rgba(uv, effect.header.y);
        let low_frequency = straight_rgb(soft);
        let detail = abs(luminance(original) - luminance(low_frequency));
        let edge = smoothstep(effect.header.z, effect.header.z + 0.04, detail);
        var result = mix(low_frequency, original, edge);
        if effect.header.w > 0.5 && effect.header.w < 1.5 {
          result = vec3f(edge);
        } else if effect.header.w > 1.5 {
          result = original + vec3f(edge) * 0.45;
        } else {
          alpha = mix(alpha, soft.a, (1.0 - edge) * effect.p0.x);
        }
        color = mix(original, result, effect.p0.x);
      }
      case 119u: {
        let map_offset = vec2f(1.5) / resolution;
        let x = vec2f(map_offset.x, 0.0);
        let y = vec2f(0.0, map_offset.y);
        let dx = straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv + x, 0.0))
          - straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv - x, 0.0));
        let dy = straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv + y, 0.0))
          - straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, uv - y, 0.0));
        var gradient = vec2f(luminance(dx), luminance(dy));
        if effect.header.w > 0.5 {
          let channel = u32(clamp(effect.header.w - 1.0, 0.0, 2.0));
          gradient = vec2f(dx[channel], dy[channel]);
        }
        let magnitude = dot(gradient, gradient);
        if magnitude > 1e-8 {
          let tangent = vec2f(-gradient.y, gradient.x) * inverseSqrt(magnitude);
          let direction = rotate2(tangent, effect.header.z) * effect.header.y / resolution;
          let original = vec4f(color * alpha, alpha);
          let total = original + textureSampleLevel(hdr_scene, linear_sampler, uv - direction, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv - direction * 0.5, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv + direction * 0.5, 0.0)
            + textureSampleLevel(hdr_scene, linear_sampler, uv + direction, 0.0);
          let result = mix(original, total * 0.2, effect.p0.x);
          color = straight_rgb(result);
          alpha = result.a;
        }
      }
      case 120u: {
        let center = effect.header.yz;
        let delta = uv - center;
        let amount = effect.header.w;
        let original = vec4f(color * alpha, alpha);
        var radial_blur = original;
        if effect.p0.x < 0.5 {
          let offset = delta * amount;
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, uv - offset * 0.5, 0.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, uv + offset * 0.5, 0.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0);
        } else {
          let pixel_delta = delta * resolution;
          let c = cos(amount * 0.5);
          let s = sin(amount * 0.5);
          let perpendicular = vec2f(-pixel_delta.y, pixel_delta.x) / resolution;
          let a = center + delta * c;
          let b = center + delta * (2.0 * c * c - 1.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, a - perpendicular * s, 0.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, a + perpendicular * s, 0.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, b - perpendicular * (2.0 * c * s), 0.0);
          radial_blur += textureSampleLevel(hdr_scene, linear_sampler, b + perpendicular * (2.0 * c * s), 0.0);
        }
        let result = mix(original, radial_blur * 0.2, effect.p0.y);
        color = straight_rgb(result);
        alpha = result.a;
      }
      case 121u: {
        let original = color;
        let low_frequency = sample_blur(uv, effect.header.y);
        var detail = (original - low_frequency) * effect.header.z + vec3f(0.5);
        if effect.header.w > 0.5 {
          detail = vec3f(luminance(detail));
        }
        color = mix(original, detail, effect.p0.x);
      }
      case 122u: {
        let original = color;
        let edge_offset = vec2f(effect.header.z) / resolution;
        let neighbors =
          straight_rgb(textureSample(hdr_scene, linear_sampler, uv + vec2f(edge_offset.x, 0.0)))
          + straight_rgb(textureSample(hdr_scene, linear_sampler, uv - vec2f(edge_offset.x, 0.0)))
          + straight_rgb(textureSample(hdr_scene, linear_sampler, uv + vec2f(0.0, edge_offset.y)))
          + straight_rgb(textureSample(hdr_scene, linear_sampler, uv - vec2f(0.0, edge_offset.y)));
        let laplacian = original * 4.0 - neighbors;
        let gate = smoothstep(effect.header.w, effect.header.w + 0.025, abs(luminance(laplacian)));
        let sharpened = max(original + laplacian * effect.header.y * gate, vec3f(0.0));
        color = mix(original, sharpened, effect.p0.x);
      }
      case 123u: {
        var map_value = luminance(color);
        if effect.header.z > 0.5 && effect.header.z < 1.5 {
          map_value = color.r;
        } else if effect.header.z > 1.5 && effect.header.z < 2.5 {
          map_value = color.g;
        } else if effect.header.z > 2.5 && effect.header.z < 3.5 {
          map_value = color.b;
        } else if effect.header.z > 3.5 {
          map_value = alpha;
        }
        map_value = select(map_value, 1.0 - map_value, effect.header.w > 0.5);
        let radius = effect.header.y * pow(clamp(map_value, 0.0, 1.0), max(effect.p0.x, 0.1));
        if radius > 0.0 {
          let soft = sample_blur_rgba(uv, radius);
          let result = mix(vec4f(color * alpha, alpha), soft, effect.p0.y);
          alpha = result.a;
          color = straight_rgb(result);
        }
      }
      case 131u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let span = dot(abs(direction), resolution);
        let radius = max(effect.header.w, 1.0);
        let boundary = span * 0.5 - effect.header.y * (span + radius);
        let distance = dot((input.uv - vec2f(0.5)) * resolution, direction) - boundary;
        let source_distance = dot((uv - vec2f(0.5)) * resolution, direction) - boundary;
        let back = step(1.5707963 * radius, source_distance);
        let t = clamp(distance / radius, 0.0, 1.0);
        let shade = 0.7 + 0.3 * sqrt(1.0 - t * t);
        color = mix(color, effect.p0.xyz, back * effect.p0.w) * shade;
        let visible = all(abs(uv - vec2f(0.5)) <= vec2f(0.5));
        alpha *= select(0.0, clamp(radius - distance + 0.5, 0.0, 1.0), visible);
      }

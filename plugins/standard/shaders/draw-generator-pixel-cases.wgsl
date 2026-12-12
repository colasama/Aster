
      case 269u: {
        let size = resolution.y * effect.header.w;
        let point = (uv - effect.header.yz) * resolution / size;
        let silk = iris_silk(point, effect.p0.x, effect.p0.y, effect.p1.rgb, effect.p2.rgb, effect.p0.z, 1.0 / size);
        let linear_silk = select(silk / 12.92, pow((silk + vec3f(0.055)) / 1.055, vec3f(2.4)), silk > vec3f(0.04045));
        color = mix(color, linear_silk, effect.p0.w);
      }
      case 267u: {
        let start = effect.header.yz;
        let aspect = vec2f(resolution.x / resolution.y, 1.0);
        let direction = (vec2f(effect.header.w, effect.p0.x) - start) * aspect;
        let delta = (uv - start) * aspect;
        let length2 = max(dot(direction, direction), 0.000001);
        var coordinate = 0.0;
        if effect.p2.w > 1.5 {
          let cross = dot(vec2f(-direction.y, direction.x), delta);
          let along = dot(direction, delta);
          if cross != 0.0 || along != 0.0 {
            coordinate = fract(atan2(cross, along) / 6.28318530718 + 1.0);
          }
        } else if effect.p2.w > 0.5 {
          coordinate = min(sqrt(dot(delta, delta) / length2), 1.0);
        } else {
          coordinate = clamp(dot(delta, direction) / length2, 0.0, 1.0);
        }
        // Select the last matching interval so coincident stops form a hard edge.
        let stops = vec3f(effect.p1.zw, effect.p2.x);
        let upper_half = coordinate >= stops.y;
        let right = coordinate >= select(stops.x, stops.z, upper_half);
        let low = select(vec2f(0.0, stops.x), stops.yz, upper_half);
        let high = select(stops.xy, vec2f(stops.z, 1.0), upper_half);
        let first = select(effect.p0.yz, vec2f(effect.p0.w, effect.p1.x), upper_half);
        let last = select(effect.p0.zw, effect.p1.xy, upper_half);
        let a = u32(select(first.x, first.y, right));
        let b = u32(select(last.x, last.y, right));
        let rgb_a = vec3f((vec3u(a) >> vec3u(16u, 8u, 0u)) & vec3u(255u)) / 255.0;
        let rgb_b = vec3f((vec3u(b) >> vec3u(16u, 8u, 0u)) & vec3u(255u)) / 255.0;
        let width = select(high.x - low.x, high.y - low.y, right);
        let t = select(clamp((coordinate - select(low.x, low.y, right)) / max(width, 0.000001), 0.0, 1.0), 1.0, width <= 0.0);
        let gradient = mix(rgb_a, rgb_b, select(t, t * t * (3.0 - 2.0 * t), effect.p2.y > 0.5));
        let linear_gradient = select(gradient / 12.92, pow((gradient + vec3f(0.055)) / 1.055, vec3f(2.4)), gradient > vec3f(0.04045));
        color = mix(color, linear_gradient, effect.p2.z);
      }
      case 212u: {
        let local = rotate2(input.position.xy - effect.header.yz * resolution, -effect.p0.y);
        let radii = max(vec2f(effect.header.w, effect.p0.x) * 0.5, vec2f(0.5));
        let point = local / radii;
        let radius = length(point);
        let gradient = length(point / radii);
        let distance = select(-min(radii.x, radii.y), radius * (radius - 1.0) / max(gradient, 1e-10), gradient > 0.0);
        let edge = select(abs(distance) - effect.p0.z * 0.5, distance, effect.p1.x > 0.5);
        let shape = 1.0 - smoothstep(-0.5, 0.5 + effect.p0.w, edge);
        let amount = shape * effect.p2.x * effect.p2.y;
        let coverage = alpha + amount * (1.0 - alpha);
        color = mix(color, effect.p1.yzw, amount / max(coverage, 0.00001));
        alpha = coverage;
      }
      case 213u: {
        let a = effect.header.yz * resolution;
        let control = vec2f(effect.header.w, effect.p0.x) * resolution;
        let end = effect.p0.yz * resolution;
        let b = 2.0 * (control - a);
        let c = a - 2.0 * control + end;
        let t0 = effect.p1.y;
        let t1 = effect.p1.z;
        let p0 = a + (b + c * t0) * t0;
        let p1 = a + (b + c * t1) * t1;
        let handle = p0 + (0.5 * b + c * t0) * (t1 - t0);
        let point = input.position.xy;
        let extent = effect.p0.w * 0.5 + effect.p1.x + 0.5;
        if t1 > t0 && all(point >= min(p0, min(handle, p1)) - extent)
          && all(point <= max(p0, max(handle, p1)) + extent) {
          // Bound each chord by the exact maximum quadratic deviation |c| * dt² / 4.
          let count = clamp(ceil(sqrt(length(c) * 2.0) * (t1 - t0)), 1.0, 128.0);
          let step_size = (t1 - t0) / count;
          let pad = extent + length(c) * step_size * step_size * 0.25;
          var nearest2 = pad * pad;
          var previous = p0;
          for (var i = 1u; i <= u32(count); i += 1u) {
            let t = t0 + f32(i) * step_size;
            let next = a + (b + c * t) * t;
            if all(point >= min(previous, next) - pad) && all(point <= max(previous, next) + pad) {
              let chord = next - previous;
              let offset = point - previous;
              let local = clamp(dot(offset, chord) / max(dot(chord, chord), 0.000001), 0.0, 1.0);
              let delta = offset - chord * local;
              nearest2 = min(nearest2, dot(delta, delta));
            }
            previous = next;
          }
          let edge = sqrt(nearest2) - effect.p0.w * 0.5;
          let shape = 1.0 - smoothstep(-0.5, 0.5 + effect.p1.x, edge);
          let amount = shape * effect.p2.z * effect.p2.w;
          let coverage = alpha + amount * (1.0 - alpha);
          color = mix(color, vec3f(effect.p1.w, effect.p2.xy), amount / max(coverage, 0.00001));
          alpha = coverage;
        }
      }
      case 214u: {
        let width = max(effect.p0.x, 0.25) * 0.5;
        let radius = max(effect.header.y, 0.5);
        let interval = sample_alpha_cross(uv, width);
        let glow_interval = sample_alpha_cross(uv, width + radius);
        let edge = interval.y - interval.x;
        let halo = glow_interval.y - glow_interval.x;
        let segment = max(effect.header.z, 2.0);
        let phase = dot(input.position.xy, vec2f(0.70710678)) / segment + effect.header.w / 6.2831853;
        let dash = 1.0 - smoothstep(0.29 - 0.5 / segment, 0.29 + 0.5 / segment, abs(fract(phase) - 0.5));
        let amount = (edge + 0.32 * halo) * dash * effect.p1.x * effect.p1.y;
        let coverage = alpha + min(amount, 1.0) * (1.0 - alpha);
        color = mix(color, effect.p0.yzw, min(amount, 1.0) / max(coverage, 0.00001));
        color += effect.p0.yzw * max(amount - 1.0, 0.0);
        alpha = coverage;
      }
      case 215u: {
        let point = rotate2(input.position.xy, -effect.header.z);
        let spacing = max(effect.header.y, 1.0);
        var wiggle = 0.0;
        if effect.p0.x > 0.0 {
          let local = point / spacing + vec2f(effect_time * effect.p0.y);
          wiggle = (fractal_noise(local) - 0.5) * effect.p0.x;
        }
        let distance = abs(fract((point.y + wiggle) / spacing) - 0.5) * spacing;
        let line = clamp(effect.header.w * 0.5 + 0.5 - distance, 0.0, 1.0);
        color = mix(color, vec3f(effect.p0.zw, effect.p1.x), line * effect.p1.y * effect.p1.z * alpha);
      }
      case 216u: {
        if effect.p0.y > 0.0 {
          let start = effect.header.yz * resolution;
          let segment = vec2f(effect.header.w, effect.p0.x) * resolution - start;
          let point = input.position.xy - start;
          let t = clamp(dot(point, segment) / max(dot(segment, segment), 0.0001), 0.0, effect.p0.y);
          let edge = length(point - segment * t) - effect.p0.z * 0.5;
          let amount = (1.0 - smoothstep(-0.5, 0.5 + effect.p0.w, edge)) * effect.p1.w * effect.p2.x;
          let coverage = alpha + amount * (1.0 - alpha);
          color = mix(color, effect.p1.xyz, amount / max(coverage, 0.00001));
          alpha = coverage;
        }
      }
      case 217u: {
        let sampled = straight_rgb(textureSample(hdr_scene, linear_sampler, effect.header.yz));
        let difference = length(color - sampled);
        let amount = 1.0 - smoothstep(effect.header.w, effect.header.w + max(effect.p0.x, 0.00001), difference);
        color = mix(color, effect.p0.yzw, amount * effect.p1.x * effect.p1.y);
      }
      case 218u: {
        let delta = (uv - effect.header.yz) * resolution;
        if dot(delta, delta) < effect.p0.y * effect.p0.y {
          let sampled = straight_rgb(textureSampleLevel(hdr_scene, linear_sampler, effect.header.yz, 0.0));
          let difference = length(color - sampled);
          let amount = 1.0 - smoothstep(effect.header.w, effect.header.w + max(effect.p0.x, 0.00001), difference);
          let region = 1.0 - smoothstep(effect.p0.y * 0.82, effect.p0.y, length(delta));
          color = mix(color, vec3f(effect.p0.zw, effect.p1.x), amount * region * effect.p1.y * effect.p1.z);
        }
      }

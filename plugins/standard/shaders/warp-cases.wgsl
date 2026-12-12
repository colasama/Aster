
      case 66u: {
        // The nearest point on two offset rectangular lattices is a hex cell center.
        let center = effect.header.zw;
        let size = effect.header.y * effect.p0.y;
        if size > 0.0 {
          let point = rotate2((uv - center) * resolution, -effect.p0.x);
          let pitch = vec2f(1.7320508, 3.0) * size;
          let a = point - round(point / pitch) * pitch;
          let b = point - (floor(point / pitch) + 0.5) * pitch;
          let offset = select(a, b, dot(b, b) < dot(a, a));
          uv -= rotate2(offset, effect.p0.x) * effect.p0.z / resolution;
        }
      }
      case 72u: {
        let center = vec2f(effect.header.w, effect.p0.x);
        let diameter = min(resolution.x, resolution.y);
        var remapped = uv;
        if effect.header.y > 0.5 {
          let angle = (uv.x - 0.5) * 6.2831853 - effect.p0.y;
          remapped = center + vec2f(cos(angle), sin(angle)) * (uv.y * diameter * 0.5) / resolution;
        } else {
          let delta = (uv - center) * resolution;
          let angle = atan2(delta.y, select(delta.x, 0.000001, all(delta == vec2f(0.0))));
          remapped = vec2f(
            fract((angle + effect.p0.y) / 6.2831853 + 0.5),
            clamp(length(delta) * 2.0 / diameter, 0.0, 1.0),
          );
        }
        uv = mix(uv, remapped, effect.header.z);
      }
      case 73u: {
        let shifted = uv - effect.header.yz / resolution;
        uv = select(shifted, fract(shifted), effect.header.w > 0.5);
      }
      case 74u: {
        let delta = uv - effect.header.yz;
        let point = abs(delta * resolution);
        let distance = select(length(point), max(point.x, point.y), effect.p0.z > 0.5);
        let region = 1.0 - smoothstep(effect.p0.x, effect.p0.x + max(effect.p0.y, 0.5), distance);
        uv += delta * ((1.0 / max(effect.header.w, 0.01) - 1.0) * region);
      }
      case 75u: {
        let delta = uv - effect.header.yz;
        let point = delta * resolution;
        if dot(point, point) < effect.p0.y * effect.p0.y {
          let distance = length(point);
          let falloff = 1.0 - smoothstep(effect.p0.y * 0.7, effect.p0.y, distance);
          let phase = distance / max(effect.p0.x, 1.0) * 6.283185 + effect.p0.z + warp_time * effect.p0.w;
          uv += delta * (sin(phase) * effect.header.w * falloff / max(distance, 0.0001));
        }
      }
      case 76u: {
        let point = vec3f(uv, 1.0);
        let w = dot(point, effect.p1.xyz);
        if abs(w) > 1e-18 {
          let pinned = vec2f(dot(point, effect.header.yzw), dot(point, effect.p0.xyz)) / w;
          uv = mix(uv, pinned, effect.p1.w);
        } else {
          uv = mix(uv, vec2f(-1.0), effect.p1.w);
        }
      }
      case 87u: {
        if any(effect.header.yz != vec2f(0.0)) {
          let grain = max(effect.header.w, 1.0);
          let cell = floor(input.position.xy / grain);
          let evolution = effect.p0.y + warp_time * 0.03;
          let seed = cell + vec2f(effect.p0.x + floor(evolution));
          let a = vec2f(hash(seed), hash(seed + vec2f(83.1)));
          let b = vec2f(hash(seed + vec2f(1.0)), hash(seed + vec2f(84.1)));
          let offsets = mix(a, b, smoothstep(0.0, 1.0, fract(evolution))) * 2.0 - vec2f(1.0);
          uv += offsets * effect.header.yz / resolution;
        }
      }
      case 124u: {
        let delta = uv - effect.header.yz;
        let pixel_delta = delta * resolution;
        let radius = effect.header.w;
        if dot(pixel_delta, pixel_delta) < radius * radius && radius > 0.0 {
          let t = 1.0 - length(pixel_delta) / radius;
          let profile = t * sqrt(t) * smoothstep(0.0, 0.18, t);
          uv -= delta * (effect.p0.x * profile * 0.72);
        }
      }
      case 125u: {
        let center = vec2f(effect.header.w, effect.p0.x);
        let scale = max(effect.p0.y, 0.01);
        let aspect = vec2f(resolution.x / resolution.y, 1.0);
        let centered_uv = (uv - center) * aspect / scale;
        let radius_squared = dot(centered_uv, centered_uv);
        let strength = tan(clamp(effect.header.y, 0.0, 0.99) * 1.5707963) * 0.16;
        let signed_strength = select(strength, -strength, effect.header.z > 0.5);
        uv = center + centered_uv * (1.0 + signed_strength * radius_squared) / aspect;
      }
      case 126u: {
        let axis = (vec2f(effect.header.w, effect.p0.x) - effect.header.yz) * resolution;
        let squared = max(dot(axis, axis), 1e-8);
        let progress = dot((uv - effect.header.yz) * resolution, axis) / squared;
        if progress > 0.0 && progress < 1.0 {
          let normal = vec2f(-axis.y, axis.x) * inverseSqrt(squared);
          uv -= normal * (sin(progress * 3.14159265) * effect.p0.y) / resolution;
        }
      }
      case 127u: {
        let radius = max(effect.header.w, 1.0);
        let axis = vec2f(cos(effect.p0.x), sin(effect.p0.x));
        let x = dot((uv - effect.header.yz) * resolution, axis);
        if abs(x) <= radius {
          let arc = asin(clamp(x / radius, -1.0, 1.0)) * radius;
          uv += axis * ((arc - x) * effect.p0.y) / resolution;
        }
      }
      case 128u: {
        let center = effect.header.yz;
        let radius = max(effect.header.w, 1.0);
        let local = (uv - center) * resolution / (radius * max(effect.p0.y, 0.01));
        let squared = dot(local, local);
        if squared < 1.0 {
          let depth = sqrt(1.0 - squared);
          let angle = atan2(local.x, depth) + effect.p0.x;
          let longitude = fract(angle / 6.2831853 + 0.5) * 2.0 - 1.0;
          let latitude = asin(clamp(local.y, -1.0, 1.0)) / 1.5707963;
          let spherical = center + vec2f(longitude, latitude) * radius / resolution;
          uv = mix(uv, spherical, 1.0 - smoothstep(0.98, 1.0, sqrt(squared)));
        }
      }
      case 129u: {
        let horizontal = sin(uv.y * effect.p0.x * 6.283185 + effect.p0.y) * effect.header.y;
        let vertical = sin(uv.x * effect.header.w * 6.283185 + effect.p0.y) * effect.header.z;
        uv += vec2f(horizontal, vertical) * effect.p0.z / resolution;
      }
      case 130u: {
        var local = rotate2(uv - vec2f(0.5), -effect.p0.y);
        if effect.header.y < 0.5 {
          local.y += (local.x * local.x - 0.25) * effect.header.z;
        } else if effect.header.y < 1.5 {
          local.y += sin((local.x + 0.5) * 6.283185) * effect.header.z * 0.28;
        } else if effect.header.y < 2.5 {
          local += vec2f(
            sin((local.y + 0.5) * 6.283185),
            sin((local.x + 0.5) * 6.283185),
          ) * effect.header.z * 0.2;
        } else {
          let radius_squared = dot(local, local) * 4.0;
          local *= 1.0 + effect.header.z * (1.0 - radius_squared) * 0.6;
        }
        local += vec2f(local.y * effect.header.w, local.x * effect.p0.x) * 0.5;
        uv = rotate2(local, effect.p0.y) + vec2f(0.5);
      }
      case 131u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let span = dot(abs(direction), resolution);
        let radius = max(effect.header.w, 1.0);
        let boundary = span * 0.5 - effect.header.y * (span + radius);
        let distance = dot((uv - vec2f(0.5)) * resolution, direction) - boundary;
        if distance < radius {
          let arc = asin(max(distance, 0.0) / radius) * radius;
          let back = 3.14159265 * radius - arc - min(distance, 0.0);
          let back_uv = uv + direction * (back - distance) / resolution;
          if all(abs(back_uv - vec2f(0.5)) <= vec2f(0.5)) {
            uv = back_uv;
          } else if distance > 0.0 {
            uv += direction * (arc - distance) / resolution;
          }
        }
      }

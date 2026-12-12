
      case 156u: {
        let spacing = max(sqrt((resolution.x * resolution.y) / max(effect.header.y, 1.0)), effect.header.z * 2.5 + 3.0);
        let row = (input.position.y + effect_time * effect.header.w) / spacing;
        let wobble = sin(floor(row) * 1.73 + effect_time * 2.0) * effect.p0.x;
        let point = vec2f((input.position.x + wobble) / spacing, row);
        let cell = floor(point) + effect.p1.y;
        let random = vec2f(hash(cell), hash(cell + 47.0));
        let radius = effect.header.z * mix(0.55, 1.25, hash(cell + 91.0));
        let delta = (fract(point) - 0.5) * spacing - (random - 0.5) * (spacing - 2.0 * radius - 3.0);
        let dist2 = dot(delta, delta);
        if dist2 < (radius + 1.5) * (radius + 1.5) {
          let distance = sqrt(dist2);
          let ring = 1.0 - smoothstep(0.0, 1.5, abs(distance - radius));
          let disk = 1.0 - smoothstep(radius, radius + 1.5, distance);
          let lens = delta * (distance / max(radius, 0.5)) * (0.4 * effect.p0.y);
          if effect.p0.y > 0.0 {
            let sample_color = textureSampleLevel(hdr_scene, linear_sampler, uv - lens / resolution, 0.0);
            color = mix(color, straight_rgb(sample_color), disk * 0.65);
          }
          let bubble_color = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
          let spec = 1.0 - smoothstep(radius * 0.08, radius * 0.25, length(delta + radius * 0.45));
          color += bubble_color * (ring * 0.85 + spec);
          alpha = max(alpha, max(ring * 0.75, spec));
        }
      }
      case 157u: {
        let radius = max(effect.header.z, 0.5);
        let thickness = effect.header.w * 0.5;
        let spacing = max(min(resolution.x, resolution.y) / max(effect.header.y, 0.1),
          2.0 * (radius + thickness + 0.5));
        let point = input.position.xy / spacing;
        let cell = floor(point) + effect.p1.y;
        let clock = effect_time * effect.p0.x / radius + hash(cell + 97.0);
        let seed = cell + vec2f(floor(clock) * 53.0, 0.0);
        let random = vec2f(hash(seed), hash(seed + 53.0));
        let delta = (fract(point) - 0.5) * spacing - (random - 0.5) * (spacing - 2.0 * (radius + thickness + 0.5));
        let phase = fract(clock);
        let distance = abs(length(delta) - phase * radius);
        let ring = 1.0 - smoothstep(thickness - 0.5, thickness + 0.5, distance);
        let strength = ring * (1.0 - phase) * effect.p0.y;
        color += vec3f(effect.p0.z, effect.p0.w, effect.p1.x) * strength;
        alpha = max(alpha, min(strength, 1.0));
      }
      case 158u: {
        let spacing = max(resolution.x / max(effect.header.y, 2.0), 1.0);
        let direction = vec2f(cos(effect.p0.x), sin(effect.p0.x));
        let normal = vec2f(-direction.y, direction.x);
        let along = dot(input.position.xy, direction) / max(effect.header.z, 1.0);
        let row = floor(along);
        let t = fract(along);
        let wave = sin(t * 3.14159265 - effect_time * effect.p0.z + row * 2.7) * effect.p0.y * t;
        let across = (dot(input.position.xy, normal) - wave) / spacing;
        let cell = vec2f(floor(across), row);
        let offset = (hash(cell) - 0.5) * max(spacing - effect.header.w - 1.0, 0.0);
        let distance = abs((fract(across) - 0.5) * spacing - offset);
        let radius = effect.header.w * 0.5 * (1.0 - t * t);
        let strand = clamp(radius + 0.5 - distance, 0.0, 1.0) * (1.0 - smoothstep(0.88, 1.0, t));
        let amount = strand * effect.p1.z;
        color = mix(color, vec3f(effect.p0.w, effect.p1.x, effect.p1.y), amount);
        alpha = max(alpha, amount);
      }
      case 159u: {
        let point = input.position.xy - effect.header.yz * resolution;
        let reach = effect.p0.x * 2.0 + effect.header.w * 2.0 / sqrt(max(effect.p0.z, 0.1));
        let bounds = vec2f(reach, reach + 2.0 * abs(effect.p0.y));
        if all(abs(point) < bounds) {
          var field = 0.0;
          var slope = vec2f(0.0);
          for (var index = 0u; index < 6u; index += 1u) {
            let clock = effect_time * 0.5 + f32(index) / 6.0;
            let seed = vec2f(f32(index) + effect.p1.z, floor(clock));
            let age = fract(clock) * 2.0;
            let angle = hash(seed) * 6.283185;
            let velocity = vec2f(cos(angle), sin(angle)) * effect.p0.x;
            let delta = point - velocity * age - vec2f(0.0, effect.p0.y * age * age * 0.5);
            let size = max(effect.header.w * mix(0.6, 1.2, hash(seed + 71.0)), 0.5);
            let falloff = effect.p0.z / (size * size);
            let envelope = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(1.6, 2.0, age));
            let contribution = exp(-dot(delta, delta) * falloff) * envelope;
            field += contribution;
            slope += delta * (contribution * falloff);
          }
          let mercury = smoothstep(0.48, 0.60, field);
          if mercury > 0.0 {
            let normal = normalize(vec3f(slope * effect.header.w, 0.3 + field * 0.2));
            let reflection = reflect(vec3f(0.0, 0.0, -1.0), normal);
            let sky = smoothstep(-0.04, 0.12, -reflection.y);
            let specular = pow(max(dot(reflection, vec3f(-0.48, -0.64, 0.6)), 0.0), 28.0);
            let metal = vec3f(effect.p0.w, effect.p1.x, effect.p1.y) * (0.17 + 0.8 * sky + 0.25 * abs(reflection.y));
            color = mix(color, metal + 1.5 * specular, mercury);
            alpha = max(alpha, mercury);
          }
        }
      }
      case 160u: {
        let delta = input.position.xy - effect.header.yz * resolution;
        let lifetime = max(effect.p0.x, 0.1);
        let velocity = max(effect.p0.y, 0.0);
        let gravity = effect.p1.x;
        let reach = velocity * lifetime + effect.p1.y + 0.5;
        if effect.header.w > 0.0 && abs(delta.x) <= reach
          && abs(delta.y - gravity * lifetime * lifetime * 0.25) <= reach + abs(gravity) * lifetime * lifetime * 0.25 {
          let rate = min(effect.header.w, 50.0);
          let clock = effect_time * rate;
          let speed_bound = max(velocity + abs(gravity) * lifetime, 0.0001);
          var field = 0.0;
          var index = 0.0;
          // Skip whole groups of births when even the fastest trajectory could
          // not reach this fragment before the next candidate age.
          while index < min(rate * lifetime, 1500.0) {
            let age = (index + fract(clock)) / rate;
            if age >= lifetime { break; }
            let travel = velocity * age;
            let local = delta - vec2f(0.0, gravity * age * age * 0.5);
            let gap = abs(length(local) - travel) - effect.p1.y - 0.5;
            if gap <= 0.0 {
              let seed = vec2f(floor(clock) - index, effect.p2.y);
              let angle = effect.p0.z + (hash(seed) - 0.5) * effect.p0.w;
              let distance = length(local - vec2f(cos(angle), sin(angle)) * travel);
              let progress = age / lifetime;
              let radius = effect.p1.y * (1.0 - progress * 0.55);
              field += clamp(radius + 0.5 - distance, 0.0, 1.0) * (1.0 - smoothstep(0.8, 1.0, progress));
            }
            index += max(floor(gap * rate / speed_bound), 1.0);
          }
          color += vec3f(effect.p1.z, effect.p1.w, effect.p2.x) * field;
          alpha = max(alpha, min(field, 1.0));
        }
      }
      case 161u: {
        if effect.header.y > 0.0 {
          if any(abs(uv - 0.5) > vec2f(0.5)) {
            alpha = 0.0;
          } else if effect.p0.w > 0.0 {
            alpha *= 1.0 - smoothstep(1.0 - effect.p0.w, 1.0, effect.header.y);
          }
        }
      }
      case 163u: {
        let delta = input.position.xy - effect.header.yz * resolution;
        let distance = length(delta) / max(min(resolution.x, resolution.y), 1.0);
        let phase = (distance * effect.header.w - effect_time * effect.p0.x) * 6.283185;
        let amplitude = exp(-distance * effect.p0.y) * effect.p0.z;
        let wave = sin(phase) * amplitude;
        let slope = cos(phase) * amplitude - wave * effect.p0.y / max(effect.header.w * 6.283185, 0.001);
        let direction = delta / max(length(delta), 0.001);
        let normal = normalize(vec3f(-direction * slope, 1.0));
        let specular = pow(max(dot(normal, vec3f(-0.48, -0.36, 0.8)), 0.0), 36.0);
        let wave_color = vec3f(effect.p0.w, effect.p1.x, effect.p1.y);
        let reflected = color * max(1.0 + wave * 0.35, 0.0) + wave_color * (max(wave, 0.0) + specular * amplitude);
        color = mix(color, reflected, effect.p1.z);
      }

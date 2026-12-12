
      case 180u: {
        let delta = uv - effect.header.yz;
        let distance = length(delta * resolution);
        let strength = effect.p0.y * effect.p1.y;
        if distance > 0.0 && effect.header.w > 0.0 && strength > 0.0 {
          let length_px = min(distance, effect.header.w);
          let taps = clamp(ceil(length_px), 1.0, 8.0);
          let stride = delta * (length_px / (distance * taps));
          var accumulated = vec3f(0.0);
          for (var index = 1u; index <= u32(taps); index += 1u) {
            let sample_color = textureSampleLevel(hdr_scene, linear_sampler, uv - stride * f32(index), 0.0).rgb;
            let brightness = luminance(sample_color);
            accumulated += sample_color * (max(brightness - effect.p0.x, 0.0) / max(brightness, 0.0001));
          }
          let rays = accumulated * vec3f(effect.p0.zw, effect.p1.x) * (strength / taps);
          color += rays;
          alpha = max(alpha, min(luminance(rays), 1.0));
        }
      }
      case 181u: {
        let source = effect.header.yz * resolution;
        let axis = vec2f(effect.header.w, effect.p0.x) * resolution - source;
        let point = input.position.xy - source;
        let distance = length(point);
        let alignment = dot(axis, point) / max(length(axis) * distance, 0.000001);
        let cone = smoothstep(effect.p0.z, effect.p0.y, alignment);
        if cone > 0.0 {
          let falloff = pow(1.0 + distance / max(length(resolution), 1.0), -effect.p0.w);
          let strength = cone * falloff * effect.p1.x;
          color += effect.p1.yzw * strength;
          alpha = max(alpha, min(strength, 1.0));
        }
      }
      case 182u: {
        let direction = vec2f(cos(effect.header.y), sin(effect.header.y));
        let phase = effect_time * effect.p1.w;
        let seed = hash(vec2f(effect.p2.x)) * 100.0;
        let edge = 0.5 - dot(uv - 0.5, direction) / (abs(direction.x) + abs(direction.y));
        let distance = edge + 0.07 * sin(phase + seed);
        if distance < effect.header.z + effect.header.w + 0.14 {
          let turbulence = fractal_noise(uv * 3.2 + vec2f(seed + phase));
          let leak = 1.0 - smoothstep(effect.header.z, effect.header.z + effect.header.w,
            distance + (turbulence - 0.5) * 0.28);
          let tint = mix(effect.p1.xyz, effect.p0.yzw, clamp(distance / effect.header.z, 0.0, 1.0));
          color += tint * (leak * effect.p0.x * effect.p2.y);
        }
      }
      case 183u: {
        let center = effect.header.yz * resolution;
        let delta = input.position.xy - center;
        let local = abs(rotate2(delta, -effect.header.w));
        let width = max(effect.p0.y, 0.5);
        let streak = exp(-local.x / max(effect.p0.x, 1.0) - local.y / width);
        let halo = exp(-length(delta) / (width * 10.0));
        var ghosts = 0.0;
        if effect.p0.w > 0.0 {
          let axis = resolution * 0.5 - center;
          let first = exp(-length(delta - axis * 0.72) / (width * 4.0));
          let second = exp(-length(delta - axis * 1.3) / (width * 2.5));
          ghosts = (first + second) * effect.p0.w;
        }
        let flare = (streak + halo * 0.4 + ghosts) * effect.p0.z;
        color += effect.p1.xyz * flare;
        alpha = max(alpha, clamp(flare, 0.0, 1.0));
      }
      case 184u: {
        let strength = effect.header.y * effect.p1.y;
        if strength > 0.0 {
          let point = (input.position.xy - effect.p0.xy * effect_time) / max(effect.header.z, 1.0);
          let density = clamp((fractal_noise(point) - 0.3) * 1.45, 0.0, 1.0);
          let falloff = pow(max(clamp(1.0 - uv.y, 0.0, 1.0), 0.000001), effect.header.w);
          color = mix(color, vec3f(effect.p0.zw, effect.p1.x), density * strength * falloff);
        }
      }
      case 185u: {
        let point = input.position.xy / max(effect.header.y, 1.0);
        let phase = effect_time * effect.header.z;
        let waves = clamp(round(effect.header.w), 1.0, 8.0);
        // Sum the curvature of traveling waves. A small Jacobian determinant
        // means refracted rays converge at the chosen water depth.
        var curvature = vec3f(0.0);
        var axis = vec2f(0.8, 0.6);
        for (var i = 0u; i < u32(waves); i += 1u) {
          let frequency = 3.1 + 0.63 * f32(i);
          let wave = sin(dot(point, axis) * frequency + phase * (1.0 + 0.22 * f32(i)));
          curvature += vec3f(axis.x * axis.x, axis.y * axis.y, axis.x * axis.y) * wave;
          axis = vec2f(-0.28 * axis.x - 0.96 * axis.y, 0.96 * axis.x - 0.28 * axis.y);
        }
        curvature *= 2.0 * effect.p0.y / sqrt(waves);
        let area = (1.0 - curvature.x) * (1.0 - curvature.y) - curvature.z * curvature.z;
        let focus = max(1.0 / (0.12 + abs(area)) - 1.0, 0.0);
        color += vec3f(effect.p0.zw, effect.p1.x) * (0.23 * focus * effect.p0.x * effect.p1.y);
      }
      case 186u: {
        let exposure = effect.p0.y * effect.p0.w;
        if exposure > 0.0 {
          let stride = (uv - effect.header.yz) * (effect.header.w / 6.0);
          var illumination = vec3f(0.0);
          var decay = 1.0;
          for (var i = 1u; i <= 6u; i += 1u) {
            let sample_color = textureSampleLevel(hdr_scene, linear_sampler, uv - stride * f32(i), 0.0).rgb;
            let brightness = luminance(sample_color);
            illumination += sample_color * (max(brightness - effect.p0.z, 0.0) * decay / max(brightness, 0.0001));
            decay *= effect.p0.x;
            if decay == 0.0 { break; }
          }
          let rays = illumination * effect.p1.xyz * exposure;
          color += rays;
          alpha = max(alpha, min(luminance(rays), 1.0));
        }
      }
      case 187u: {
        let start = effect.header.yz * resolution;
        let segment = vec2f(effect.header.w, effect.p0.x) * resolution - start;
        let point = input.position.xy - start;
        let progress = clamp(dot(point, segment) / max(dot(segment, segment), 0.0001), 0.0, 1.0);
        let delta = point - segment * progress;
        let radius = effect.p0.y * 0.5;
        let extent = radius + max(effect.p0.z, 0.5);
        if dot(delta, delta) < extent * extent {
          let edge = length(delta) - radius;
          let pulse = 1.0 + sin(effect_time * effect.p1.y * 6.283185) * effect.p1.x;
          let core = 1.0 - smoothstep(-0.5, 0.5, edge);
          let halo = 1.0 - smoothstep(0.0, max(effect.p0.z, 0.01), edge);
          let laser = (core * 1.8 + halo * 0.55) * effect.p0.w * pulse;
          color += vec3f(effect.p1.zw, effect.p2.x) * laser;
          alpha = max(alpha, clamp(laser, 0.0, 1.0));
        }
      }

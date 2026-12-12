
      case 244u: {
        if any(abs(uv - vec2f(0.5)) > vec2f(0.5)) {
          alpha *= 1.0 - effect.header.z * effect.p0.y;
        }
      }
      case 245u: {
        let vr_polar = pow(max(cos((uv.y - 0.5) * 3.14159265), 1e-7), effect.header.w);
        let vr_red_uv = vec2f(fract(uv.x + effect.header.y * vr_polar + 1.0), uv.y);
        let vr_blue_uv = vec2f(fract(uv.x + effect.header.z * vr_polar + 1.0), uv.y);
        let vr_chromatic = vec3f(
          straight_rgb(textureSample(hdr_scene, linear_sampler, vr_red_uv)).r,
          color.g,
          straight_rgb(textureSample(hdr_scene, linear_sampler, vr_blue_uv)).b,
        );
        color = mix(color, vr_chromatic, effect.p0.x);
      }
      case 246u: {
        let band = floor(input.position.y / max(effect.header.z, 2.0));
        let frame = floor(effect_time * effect.header.w);
        let glitch = hash(vec2f(band + effect.p0.y, frame));
        let offset = (glitch - 0.5) * effect.header.y / resolution.x;
        let split = effect.p0.x / resolution.x;
        let at = vec2f(fract(uv.x + offset), uv.y);
        var result = textureSampleLevel(hdr_scene, linear_sampler, at, 0.0);
        if split > 0.0 {
          let red = textureSampleLevel(hdr_scene, linear_sampler, vec2f(fract(at.x + split), uv.y), 0.0);
          let blue = textureSampleLevel(hdr_scene, linear_sampler, vec2f(fract(at.x - split), uv.y), 0.0);
          result.r = straight_rgb(red).r * result.a;
          result.b = straight_rgb(blue).b * result.a;
        }
        let mixed = mix(vec4f(color * alpha, alpha), result, effect.p0.z);
        color = straight_rgb(mixed);
        alpha = mixed.a;
      }
      case 247u: {
        var coordinate = uv.y;
        if effect.p0.w != 0.0 {
          let longitude = (uv.x - 0.5) * 6.2831853;
          let latitude = (uv.y - 0.5) * 3.14159265;
          let y = sin(latitude) * cos(effect.p0.w) + sin(longitude) * cos(latitude) * sin(effect.p0.w);
          coordinate = 0.5 + asin(clamp(y, -1.0, 1.0)) / 3.14159265;
        }
        let gradient = mix(effect.header.yzw, effect.p0.xyz, coordinate);
        color = mix(color, color * gradient * 2.0, effect.p1.x * effect.p1.y);
      }
      case 248u: {
        let radius = max(effect.header.z, 0.5);
        let offset = vec2f(radius * 0.55) / resolution;
        let lod = clamp(log2(radius / 3.0), 0.0, settings.program.z);
        let left = fract(uv.x - offset.x);
        let right = fract(uv.x + offset.x);
        var glow = vec3f(0.0);
        for (var i = 0u; i < 5u; i += 1u) {
          var at = uv;
          if i != 0u {
            at = vec2f(select(left, right, i > 2u), uv.y + select(-offset.y, offset.y, (i & 1u) == 1u));
          }
          var tap: vec4f;
          if radius <= 2.0 {
            tap = textureSampleLevel(hdr_scene, linear_sampler, at, 0.0);
          } else {
            tap = textureSampleLevel(blur_scene, linear_sampler, at, lod);
          }
          let level = luminance(tap.rgb);
          let highlight = max(level - effect.header.y * tap.a, 0.0) / max(level, 0.0001);
          glow += tap.rgb * highlight;
        }
        color += glow * (0.2 * effect.header.w * effect.p0.x);
      }
      case 249u: {
        let offset = effect.header.yz / resolution;
        let left = fract(uv.x - offset.x);
        let right = fract(uv.x + offset.x);
        let total = textureSampleLevel(hdr_scene, linear_sampler, vec2f(left, uv.y), 0.0)
          + textureSampleLevel(hdr_scene, linear_sampler, vec2f(right, uv.y), 0.0)
          + textureSampleLevel(hdr_scene, linear_sampler, vec2f(uv.x, uv.y + offset.y), 0.0)
          + textureSampleLevel(hdr_scene, linear_sampler, vec2f(uv.x, uv.y - offset.y), 0.0);
        let result = mix(vec4f(color * alpha, alpha), total * 0.25, effect.header.w);
        color = straight_rgb(result);
        alpha = result.a;
      }
      case 250u: {
        // Interpolate adjacent slices of a 3D noise field on the unit sphere.
        let longitude = (uv.x - 0.5) * 6.2831853;
        let latitude = (uv.y - 0.5) * 3.14159265;
        let sphere = vec3f(sin(longitude) * cos(latitude), sin(latitude), cos(longitude) * cos(latitude));
        var point = sphere * (effect.header.y / 3.14159265) + vec3f(effect_time * effect.header.z);
        var amplitude = 0.5;
        var noise = 0.0;
        for (var octave = 0u; octave < 5u; octave += 1u) {
          noise += volume_noise(point) * amplitude;
          point *= 2.03;
          amplitude *= 0.5;
        }
        let level = (noise - 0.5) * effect.header.w + 0.5 + effect.p0.x;
        color = mix(color, vec3f(max(level, 0.0)), effect.p0.y * effect.p0.z);
      }

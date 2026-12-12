
      case 263u: {
        let distance = vec4f(uv.x - effect.header.y, 1.0 - effect.header.z - uv.x,
          uv.y - effect.header.w, 1.0 - effect.p0.x - uv.y) * resolution.xxyy;
        var coverage = select(0.0, 1.0, all(distance >= vec4f(0.0)));
        if effect.p0.y > 0.0 {
          let feather = vec4f(effect.p0.y);
          let edge = smoothstep(-feather, feather, distance);
          coverage = edge.x * edge.y * edge.z * edge.w;
        }
        alpha *= select(coverage, 1.0 - coverage, effect.p0.z > 0.5);
      }
      case 264u: {
        var ratio = 2.39;
        if effect.header.y > 2.5 {
          ratio = max(effect.header.z, 0.01);
        } else if effect.header.y > 1.5 {
          ratio = 1.0;
        } else if effect.header.y > 0.5 {
          ratio = 1.85;
        }
        let width = min(resolution.x, resolution.y * ratio);
        let distance = abs((uv - vec2f(0.5)) * resolution) - vec2f(width, width / ratio) * 0.5;
        let edge = select(distance.x, distance.y, resolution.x <= resolution.y * ratio);
        var matte = step(0.0, edge);
        if effect.p0.w > 0.0 { matte = smoothstep(-effect.p0.w, effect.p0.w, edge); }
        let coverage = matte * effect.p0.z * effect.p1.x;
        let matte_color = vec3f(effect.header.w, effect.p0.xy);
        let result = mix(vec4f(color * alpha, alpha), vec4f(matte_color, 1.0), coverage);
        color = straight_rgb(result);
        alpha = result.a;
      }
      case 265u: {
        let offset = abs(uv - vec2f(0.5));
        let rectangle = (vec2f(0.5) - offset) * resolution;
        var distance = min(rectangle.x, rectangle.y);
        if effect.header.z > 0.5 {
          let radial = length(offset);
          let normal = offset / resolution;
          distance = (0.5 - radial) * radial / max(length(normal), 1e-9);
          if radial == 0.0 { distance = min(resolution.x, resolution.y) * 0.5; }
        }
        let fade = pow(smoothstep(0.0, max(effect.header.y, 0.0001), distance), effect.header.w);
        alpha *= mix(1.0, fade, effect.p0.x);
      }

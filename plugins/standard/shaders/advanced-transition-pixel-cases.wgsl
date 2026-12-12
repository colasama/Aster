      case 148u: {
        alpha *= angular_wipe(uv, resolution, effect);
      }
      case 149u: {
        let grid = max(effect.header.zw, vec2f(1.0));
        let cell_position = uv * grid;
        let random_order = hash(floor(cell_position) + vec2f(effect.p0.z));
        let edge = 0.5 - abs(fract(cell_position) - 0.5);
        let border = effect.p0.x * 0.5 * smoothstep(0.0, 0.1, effect.header.y);
        let border_keep = smoothstep(max(0.0, border - 0.01), max(border, 0.00001), min(edge.x, edge.y));
        alpha *= wipe_keep(random_order, effect.header.y, effect.p0.y)
          * select(1.0, border_keep, border > 0.0);
      }
      case 150u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let tangent = vec2f(-direction.y, direction.x);
        let delta = (uv - vec2f(0.5)) * resolution;
        let across = dot(delta, direction) / dot(resolution, abs(direction)) + 0.5;
        let height = dot(resolution, abs(tangent));
        let tooth = abs(fract(across * effect.header.w) * 2.0 - 1.0) - 0.5;
        let depth = effect.p0.x * min(effect.header.y, 1.0 - effect.header.y);
        let distance = abs(dot(delta, tangent) * 2.0 / height - tooth * depth);
        let keep = wipe_keep(distance, effect.header.y, 2.0 * effect.p0.y / height);
        alpha *= select(keep, 1.0 - keep, effect.p0.z > 0.5);
      }
      case 151u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let span = dot(resolution, abs(direction));
        let coordinate = dot((uv - vec2f(0.5)) * resolution, direction) / span + 0.5;
        let keep = wipe_keep(coordinate, effect.header.y, effect.p1.x / span);
        let width = max(effect.header.w, 1.0);
        let fade = smoothstep(0.0, min(width / span, 0.5), min(effect.header.y, 1.0 - effect.header.y));
        let light = exp(-abs(coordinate - effect.header.y) * span / width) * fade * effect.p0.x;
        color += effect.p0.yzw * light;
        alpha = max(alpha * keep, min(light * 0.175, 1.0));
      }
      case 152u: {
        let direction = vec2f(cos(effect.header.z), sin(effect.header.z));
        let span = dot(resolution, abs(direction));
        let coordinate = dot((uv - vec2f(0.5)) * resolution, direction) / span + 0.5;
        let half_width = min(effect.header.w * 0.5 / span, 0.9 * min(effect.header.y, 1.0 - effect.header.y));
        let feather = effect.p0.x / span;
        let leading = wipe_keep(coordinate, effect.header.y + half_width, feather);
        let trailing = wipe_keep(coordinate, effect.header.y - half_width, feather);
        let keep = 0.5 * (leading + trailing);
        alpha *= select(keep, 1.0 - keep, effect.p0.y > 0.5);
      }
      case 153u: {
        let scale = 1.0 - effect.header.y;
        let edge = min(uv, vec2f(1.0) - uv) * resolution * scale;
        let feather = max(0.0001, effect.p0.y * smoothstep(0.0, 0.1, effect.header.y));
        alpha *= smoothstep(0.0, feather, min(edge.x, edge.y));
      }
      case 154u: {
        let center = effect.header.zw;
        let distance = length((input.uv - center) * resolution);
        let extent = length(max(center, vec2f(1.0) - center) * resolution);
        let keep = wipe_keep(distance / extent, effect.header.y, effect.p0.z / extent);
        alpha *= select(0.0, keep, all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)));
      }
      case 155u: {
        let grid = max(effect.header.zw, vec2f(1.0));
        let cell_position = input.uv * grid;
        let width = card_width(floor(cell_position), effect);
        let distance = (abs(width) * 0.5 - abs(fract(cell_position.x) - 0.5)) * resolution.x / grid.x;
        let visibility = clamp(distance + 0.5, 0.0, min(abs(width) * resolution.x / grid.x, 1.0));
        if width < 0.0 {
          color = vec3f(effect.p0.zw, effect.p1.x);
          alpha *= effect.p1.y;
        }
        color *= 0.45 + 0.55 * abs(width);
        alpha *= select(visibility, 1.0, abs(width) >= 1.0);
      }

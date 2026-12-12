      case 153u: {
        let center = effect.header.zw;
        let scale = max(1.0 - effect.header.y, 0.00001);
        let local = rotate2((uv - center) * resolution, -effect.p0.x * effect.header.y);
        uv = center + local / (scale * resolution);
      }
      case 154u: {
        let center = effect.header.zw;
        let delta = (uv - center) * resolution;
        let distance = length(delta);
        if distance < effect.p0.y {
          let falloff = 1.0 - smoothstep(0.0, effect.p0.y, distance);
          let twist = effect.header.y * effect.p0.x * 6.283185 * falloff;
          uv = center + rotate2(delta, twist) / resolution;
        }
      }
      case 155u: {
        let grid = max(effect.header.zw, vec2f(1.0));
        let cell = floor(input.uv * grid);
        let width = card_width(cell, effect);
        let center = (cell.x + 0.5) / grid.x;
        let signed_width = select(-1.0, 1.0, width >= 0.0) * max(abs(width), 0.00001);
        uv.x = center + (uv.x - center) / signed_width;
      }

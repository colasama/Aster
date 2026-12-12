
      case 161u: {
        let progress = clamp(effect.header.y, 0.0, 1.0);
        if progress > 0.0 {
          let point = uv * resolution - vec2f(0.0, effect.p0.x * progress * progress);
          let travel = progress * effect.header.w * effect.p0.y;
          let inv_tile = 1.0 / max(effect.header.z, 1.0);
          var point_uv = vec2f(-1.0);
          // Each lane tests the inverse image of one moving group. Only
          // accept the candidate if its original tile has that same group.
          for (var side = 0u; side < 2u; side += 1u) {
            let distance = select(travel, -travel, side == 1u);
            let x = point.x - distance * effect.p1;
            let y = point.y - distance * effect.p2;
            let column = vec4u(max(x, vec4f(0.0)) * inv_tile);
            let row = vec4u(max(y, vec4f(0.0)) * inv_tile);
            var h = column * 0x9e3779b9u + row * 0x85ebca6bu + u32(effect.p0.z);
            h = (h ^ (h >> vec4u(16u))) * 0x7feb352du;
            let hit = (h >> vec4u(29u)) == (vec4u(0u, 1u, 2u, 3u) + side * 4u);
            let inside = (x >= vec4f(0.0)) & (x < vec4f(resolution.x))
              & (y >= vec4f(0.0)) & (y < vec4f(resolution.y));
            let valid = inside & hit;
            if any(valid) {
              let lane = select(select(select(3u, 2u, valid.z), 1u, valid.y), 0u, valid.x);
              point_uv = vec2f(x[lane], y[lane]) / resolution;
              break;
            }
          }
          uv = point_uv;
        }
      }
      case 162u: {
        let grain = max(effect.header.w, 1.0);
        let cell = floor(uv * resolution / grain);
        let phase = effect.p0.y + warp_time * 0.15;
        let seed = cell + vec2f(effect.p0.w, floor(phase));
        let offset_a = vec2f(hash(seed), hash(seed + 83.0));
        let next = seed + vec2f(0.0, 1.0);
        let offset_b = vec2f(hash(next), hash(next + 83.0));
        let random_offset = mix(offset_a, offset_b, smoothstep(0.0, 1.0, fract(phase))) - 0.5;
        uv += rotate2(random_offset, effect.p0.x) * effect.header.yz * effect.p0.z / resolution;
      }

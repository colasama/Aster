
      case 243u: {
        if effect.header.z == 0.0 && effect.header.w == 0.0 {
          uv.x = fract(uv.x - effect.header.y * effect.p0.x / 6.2831853);
        } else {
          let sphere_longitude = (uv.x - 0.5) * 6.283185;
          let sphere_latitude = (0.5 - uv.y) * 3.14159265;
          var sphere_direction = vec3f(
            cos(sphere_latitude) * sin(sphere_longitude),
            sin(sphere_latitude),
            cos(sphere_latitude) * cos(sphere_longitude),
          );
          let sphere_pitch = rotate2(sphere_direction.yz, effect.header.z);
          sphere_direction = vec3f(sphere_direction.x, sphere_pitch.x, sphere_pitch.y);
          let sphere_yaw = rotate2(sphere_direction.xz, effect.header.y);
          sphere_direction = vec3f(sphere_yaw.x, sphere_direction.y, sphere_yaw.y);
          let sphere_roll = rotate2(sphere_direction.xy, effect.header.w);
          sphere_direction = vec3f(sphere_roll, sphere_direction.z);
          let rotated_longitude = atan2(sphere_direction.x, sphere_direction.z);
          let rotated_latitude = asin(clamp(sphere_direction.y, -1.0, 1.0));
          let sphere_uv = vec2f(
            fract(rotated_longitude / 6.283185 + 0.5),
            0.5 - rotated_latitude / 3.14159265,
          );
          let longitude_delta = fract(sphere_uv.x - uv.x + 0.5) - 0.5;
          uv = vec2f(fract(uv.x + effect.p0.x * longitude_delta), mix(uv.y, sphere_uv.y, effect.p0.x));
        }
      }
      case 244u: {
        // Inverse stereographic projection stays continuous for fields wider than 180 degrees.
        let longitude = (uv.x - effect.header.w) * 6.2831853;
        let latitude = (uv.y - 0.5) * 3.14159265;
        let tilt = (effect.p0.x - 0.5) * 3.14159265;
        let direction = vec3f(sin(longitude) * cos(latitude), sin(latitude), cos(longitude) * cos(latitude));
        let local = rotate2(direction.yz, tilt);
        let extent = max(2.0 * tan(effect.header.y * 0.25), 0.0001);
        let projected = vec2f(0.5) + vec2f(direction.x, local.x * resolution.x / resolution.y)
          / (max(1.0 + local.y, 0.00001) * extent);
        uv = mix(uv, projected, effect.header.z * effect.p0.y);
      }


      case 164u: {
        let diameter = max(effect.header.y, 1.0) * 2.0;
        let p = input.position.xy / diameter;
        let red = fract(rotate2(p, effect.header.z)) - 0.5;
        let green = fract(rotate2(p, effect.header.w)) - 0.5;
        let blue = fract(rotate2(p, effect.p0.x)) - 0.5;
        let mono = effect.p0.y > 0.5;
        let d = vec3f(dot(red, red), dot(green, green), dot(blue, blue));
        let distance = sqrt(select(d, vec3f(d.y), mono));
        let source = clamp(select(color, vec3f(luminance(color)), mono), vec3f(0.0), vec3f(1.0));
        let ink = vec3f(1.0) - source;
        let radius = sqrt(ink / 3.14159265) + 0.143 * smoothstep(vec3f(0.78), vec3f(1.0), ink);
        let aa = 0.5 / diameter;
        let dots = smoothstep(radius - aa, radius + aa, distance);
        let mid = (source > vec3f(0.0)) & (source < vec3f(1.0));
        color = mix(color, select(source, dots, mid), effect.p0.z);
      }
      case 165u: {
        let edge_offset = vec2f(effect.header.y) / resolution;
        let horizontal = luminance(textureSample(hdr_scene, linear_sampler, uv + vec2f(edge_offset.x, 0.0)).rgb)
          - luminance(textureSample(hdr_scene, linear_sampler, uv - vec2f(edge_offset.x, 0.0)).rgb);
        let vertical = luminance(textureSample(hdr_scene, linear_sampler, uv + vec2f(0.0, edge_offset.y)).rgb)
          - luminance(textureSample(hdr_scene, linear_sampler, uv - vec2f(0.0, edge_offset.y)).rgb);
        let edge = smoothstep(effect.header.z, effect.header.z + 0.04, length(vec2f(horizontal, vertical)));
        let glowing = effect.p0.xyz * edge * effect.header.w;
        color = mix(color, select(glowing, vec3f(1.0) - glowing, effect.p0.w > 0.5), effect.p1.x);
      }
      case 166u: {
        let direction = vec2f(cos(effect.header.w), sin(effect.header.w));
        let scale = max(effect.header.y, 2.0);
        var p = input.position.xy / scale + effect.p0.y;
        var slope = 0.0;
        var period = scale;
        // Differentiate the cubic noise interpolant once per octave.
        for (var i = 0u; i < 5u && period >= 2.0; i += 1u) {
          let cell = floor(p);
          let local = fract(p);
          let t = local * local * (3.0 - 2.0 * local);
          let a = hash(cell);
          let b = hash(cell + vec2f(1.0, 0.0));
          let c = hash(cell + vec2f(0.0, 1.0));
          let d = hash(cell + 1.0);
          let gradient = vec2f(mix(b - a, d - c, t.y), mix(c - a, d - b, t.x));
          slope += dot(direction, gradient * local * (1.0 - local));
          p *= 2.0;
          period *= 0.5;
        }
        let relief = -6.0 * slope / scale * effect.header.z * effect.p0.x;
        color = mix(color, max(color + relief, vec3f(0.0)), effect.p0.z);
      }
      case 167u: {
        let grid = max(effect.header.yz, vec2f(1.0));
        let local = fract(input.uv * grid + vec2f(effect.header.w, effect.p0.x));
        let edge = min(min(local.x, 1.0 - local.x), min(local.y, 1.0 - local.y));
        if effect.p0.z > 0.0 {
          let grout = 1.0 - smoothstep(effect.p0.z * 0.5, effect.p0.z * 0.5 + 0.005, edge);
          let grout_color = vec3f(effect.p0.w, effect.p1.x, effect.p1.y);
          let result = mix(vec4f(color * alpha, alpha), vec4f(grout_color, 1.0), grout);
          color = straight_rgb(result);
          alpha = result.a;
        }
      }
      case 168u: {
        var level = luminance(color);
        if effect.header.w > 0.5 && effect.header.w < 1.5 {
          level = max(color.r, max(color.g, color.b));
        } else if effect.header.w > 1.5 {
          level = alpha;
        }
        var thresholded = smoothstep(
          effect.header.y - effect.header.z,
          effect.header.y + effect.header.z + 0.0001,
          level,
        );
        thresholded = select(thresholded, 1.0 - thresholded, effect.p0.x > 0.5);
        color = mix(color, vec3f(thresholded), effect.p0.y);
      }
      case 169u: {
        let level = clamp(luminance(color) + effect.p1.z * 0.25, 0.0, 1.0);
        let shadow_color = effect.header.yzw;
        let midtone_color = effect.p0.xyz;
        let highlight_color = vec3f(effect.p0.w, effect.p1.x, effect.p1.y);
        let low_mix = smoothstep(0.0, 0.5, level);
        let high_mix = smoothstep(0.5, 1.0, level);
        let toned = mix(mix(shadow_color, midtone_color, low_mix), highlight_color, high_mix);
        color = mix(color, toned, effect.p1.w);
      }
      case 170u: {
        let radius = max(effect.header.y, 0.25);
        let dx = vec2f(radius / resolution.x, 0.0);
        let dy = vec2f(0.0, radius / resolution.y);
        let x = textureSampleLevel(hdr_scene, linear_sampler, uv - dx, 0.0)
          - textureSampleLevel(hdr_scene, linear_sampler, uv + dx, 0.0);
        let y = textureSampleLevel(hdr_scene, linear_sampler, uv - dy, 0.0)
          - textureSampleLevel(hdr_scene, linear_sampler, uv + dy, 0.0);
        let normal = normalize(vec3f(vec2f(luminance(x.rgb), luminance(y.rgb)) * effect.header.z, 1.0));
        let light = normalize(vec3f(cos(effect.header.w), sin(effect.header.w), 0.8));
        let halfway = normalize(light + vec3f(0.0, 0.0, 1.0));
        let diffuse = 0.28 + 0.82 * max(dot(normal, light), 0.0);
        let specular = pow(max(dot(normal, halfway), 0.0), 40.0) * effect.p0.x;
        color = mix(color, color * effect.p0.yzw * diffuse + specular, effect.p1.x);
      }
      case 171u: {
        let radius = max(effect.header.y, 0.5);
        let direction = vec2f(cos(effect.p0.x), sin(effect.p0.x));
        let offset = direction * max(radius * 0.4, 0.5) / resolution;
        let field = luminance(sample_blur_rgba(uv, radius).rgb);
        let width = max(effect.header.w, 0.0001);
        let blob = smoothstep(effect.header.z - width, effect.header.z + width, field);
        var gradient: vec3f;
        if radius > 3.0 {
          let lod = min(log2(radius / 3.0), settings.program.z);
          gradient = textureSampleLevel(blur_scene, linear_sampler, uv - offset, lod).rgb
            - textureSampleLevel(blur_scene, linear_sampler, uv + offset, lod).rgb;
        } else {
          gradient = textureSampleLevel(hdr_scene, linear_sampler, uv - offset, 0.0).rgb
            - textureSampleLevel(hdr_scene, linear_sampler, uv + offset, 0.0).rgb;
        }
        let lighting = max(0.45 + luminance(gradient) * effect.p0.y, 0.0);
        let blob_color = vec3f(effect.p0.z, effect.p0.w, effect.p1.x);
        let result = mix(vec4f(color * alpha, alpha), vec4f(blob_color * lighting * blob, blob), effect.p1.y);
        color = straight_rgb(result);
        alpha = result.a;
      }

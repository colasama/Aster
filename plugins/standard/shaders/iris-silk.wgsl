
// Each folded sheet is a pair of moving polar contours. Inverting the radial
// span gives the filament coordinate without tessellation or frame history.
fn iris_silk(p: vec2f, phase: f32, twist: f32, cool: vec3f, warm: vec3f, thread: f32, pixel: f32) -> vec3f {
  let r = length(p);
  let haze = exp(-5. * dot(p - vec2f(-0.24, 0.34), p - vec2f(-0.24, 0.34)));
  let theta = atan2(p.y, p.x + 0.000001) + 2.37 * (r - 0.24) - 0.46;
  let halo = exp(-4.0 * r * r);
  var light = vec3f(0.027, 0.026, 0.069) + cool * (0.09 * halo + 0.17 * haze);
  for (var i = 0; i < 4; i += 1) {
    let k = f32(i);
    let a = theta + k * 0.76 + 0.32 * sin(phase + k * 1.6);
    let b = phase + k * 1.9;
    let bend = twist * sin(3. * a + 0.8 * sin(b)) + 0.42 * sin(5. * a - b);
    let edge = 0.42 - k * 0.046 + 0.082 * bend + 0.051 * cos(2. * a + b);
    let span = (0.18 + 0.14 * sin(2. * a + b) + 0.04 * sin(4. * a - b));
    let width = min(max(abs(span), 0.008), max(edge * 0.92, 0.008));
    let t = (edge - r) / width;
    let d = abs(edge - r);
    let hue = 0.5 + 0.5 * sin(2. * theta - phase + 2.1 * k);
    let c = mix(cool, warm, smoothstep(0.35, 0.98, hue));
    let facing = 0.5 + 0.5 * cos(3. * a + 0.7 * sin(b) + 0.75);
    light += c * exp(-48. * d) * (0.18 * facing + 0.056);
    if t > -pixel / width && t < 1.0 {
      let u = clamp(t, 0., 1.);
      let mask = smoothstep(-pixel, pixel, edge - r) * (1. - smoothstep(0.25, 1., u));
      let shimmer = 0.5 + 0.5 * sin((4. * a + phase) + 5. * u);
      let folds = 0.5 + 0.5 * cos(8. * u + 2.5 * sin(3. * a + b));
      let spec = exp(-45. * (1. - folds)) * facing;
      let grain = cos(315. * u + 4. * sin(19. * u + b));
      let filament = 1. + 0.265 * grain * thread * smoothstep(84., 199., width / pixel);
      let rim = exp(-250. * d);
      let tint = mix(c, vec3f(0.29,0.84,1.), 0.64 * shimmer * (1.-hue));
      let body = (tint + mix(vec3f(0.07,0.0,0.05),vec3f(0.15,0.08,0.16),hue)) * ((0.18 + 0.87 * folds) * (0.45 + 0.84 * facing) + rim * 0.7);
      let shine = mix(tint,vec3f(1.),0.8) * (0.60 * spec + 0.6 * facing * rim);
      let seam = 0.14 * exp(-440. * abs(d - 0.012)) + 0.09 * exp(-680. * abs(d - 0.024));
      light = mix(light, (body + shine) * filament + seam, mask * 0.92);
    }
  }
  return light;
}


fn style_alpha_at(uv: vec2f) -> f32 {
  let a = textureSampleLevel(hdr_scene, linear_sampler, uv, 0.0).a;
  return select(0.0, a, all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)));
}

// Bilinear taps from the premultiplied pyramid approximate a Gaussian with
// sigma near radius / 3. Keep the footprint outside the layer transparent.
fn style_tap(uv: vec2f, lod: f32, extent: vec2f) -> vec4f {
  if lod < 0.0 {
    let sample = textureSampleLevel(hdr_scene, linear_sampler, uv, 0.0);
    return select(vec4f(0.0), sample, all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)));
  }
  let coverage = clamp(min(uv, vec2f(1.0) - uv) * extent + vec2f(0.5), vec2f(0.0), vec2f(1.0));
  return textureSampleLevel(blur_scene, linear_sampler, uv, lod) * (coverage.x * coverage.y);
}

fn style_field(uv: vec2f, radius: f32, resolution: vec2f) -> vec4f {
  // Mip zero is half resolution, so one texel covers two source pixels.
  let mip = clamp(log2(max(radius / 6.0, 1.0)), 0.0, settings.program.z);
  let lod = select(-1.0, mip, radius > 3.0 && settings.program.z > 0.0);
  let extent = resolution * exp2(-lod - 1.0);
  let offset = vec2f(radius * 0.4) / resolution;
  let x = vec2f(offset.x, 0.0);
  let y = vec2f(0.0, offset.y);
  let center = style_tap(uv, lod, extent);
  let axial = style_tap(uv + x, lod, extent) + style_tap(uv - x, lod, extent)
    + style_tap(uv + y, lod, extent) + style_tap(uv - y, lod, extent);
  let corners = style_tap(uv + offset, lod, extent) + style_tap(uv - offset, lod, extent)
    + style_tap(uv + x - y, lod, extent) + style_tap(uv - x + y, lod, extent);
  return center * 0.25 + axial * 0.125 + corners * 0.0625;
}

// Rotate the four taps by 22.5 degrees so horizontal and vertical contours
// each see four distinct sample positions. Both lobes use the same footprint.
fn satin_alpha(uv: vec2f, a: vec2f, b: vec2f, lod: f32, extent: vec2f) -> f32 {
  let first = style_tap(uv + a, lod, extent).a + style_tap(uv - a, lod, extent).a;
  let second = style_tap(uv + b, lod, extent).a + style_tap(uv - b, lod, extent).a;
  return (first + second) * 0.25;
}

fn satin_contour(uv: vec2f, offset: vec2f, radius: f32, resolution: vec2f) -> f32 {
  if all(offset == vec2f(0.0)) { return 0.0; }
  // The wider pyramid footprint contributes the remaining variance. At
  // small radii bilinear sampling can pair adjacent binomial taps directly.
  let pyramid = radius > 3.0 && settings.program.z > 0.0;
  let mip = clamp(log2(max(radius / 4.5, 1.0)), 0.0, settings.program.z);
  let lod = select(-1.0, mip, pyramid);
  let extent = resolution * exp2(-lod - 1.0);
  let taps = select(vec2f(0.2), vec2f(0.3, 0.124264), pyramid) * radius;
  let a = taps / resolution;
  let b = vec2f(-taps.y, taps.x) / resolution;
  let forward = satin_alpha(uv + offset, a, b, lod, extent);
  let backward = satin_alpha(uv - offset, a, b, lod, extent);
  return abs(forward - backward);
}

fn style_alpha_field(uv: vec2f, radius: f32, spread: f32, resolution: vec2f) -> f32 {
  if radius <= 0.01 { return style_alpha_at(uv); }
  let field = style_field(uv, radius, resolution).a;
  return min(1.0, field / max(1.0 - spread, 0.01));
}

fn style_blend(source: vec3f, tint: vec3f, mode: f32) -> vec3f {
  if mode < 0.5 { return tint; }
  if mode < 1.5 { return source * tint; }
  let inverse = (vec3f(1.0) - source) * (vec3f(1.0) - tint);
  if mode < 2.5 { return vec3f(1.0) - inverse; }
  return select(2.0 * source * tint, vec3f(1.0) - 2.0 * inverse, source >= vec3f(0.5));
}

fn style_under(color: vec3f, alpha: f32, style_color: vec3f, style_alpha: f32) -> vec4f {
  let behind = clamp(style_alpha,0.0,1.0)*(1.0-alpha);
  let result_alpha = alpha+behind;
  return vec4f((color*alpha+style_color*behind)/max(result_alpha,0.00001),result_alpha);
}

// The post input is premultiplied. Reuse four RGBA reads for both matte
// statistics and foreground color, excluding the center for isolated holes.
struct MatteNeighbors {
  minimum: f32,
  maximum: f32,
  mean: f32,
  foreground: vec3f,
}

fn matte_neighbors(uv: vec2f, radius: f32) -> MatteNeighbors {
  let resolution = settings.resolution_time_exposure.xy;
  let offset = vec2f(radius) / resolution;
  let a = textureSampleLevel(hdr_scene, linear_sampler, uv + vec2f(offset.x, 0.0), 0.0);
  let b = textureSampleLevel(hdr_scene, linear_sampler, uv - vec2f(offset.x, 0.0), 0.0);
  let c = textureSampleLevel(hdr_scene, linear_sampler, uv + vec2f(0.0, offset.y), 0.0);
  let d = textureSampleLevel(hdr_scene, linear_sampler, uv - vec2f(0.0, offset.y), 0.0);
  let total = a + b + c + d;
  return MatteNeighbors(
    min(min(a.a, b.a), min(c.a, d.a)),
    max(max(a.a, b.a), max(c.a, d.a)),
    total.a * 0.25,
    straight_rgb(total),
  );
}

fn matte_shift(value: f32, neighbors: MatteNeighbors, shift: f32) -> f32 {
  let limit = select(min(value, neighbors.minimum), max(value, neighbors.maximum), shift > 0.0);
  return mix(value, limit, abs(shift));
}

fn matte_gamma(value: f32, gamma: f32) -> f32 {
  if gamma == 1.0 { return value; }
  return pow(value, 1.0 / max(gamma, 0.01));
}

fn matte_channel(color: vec3f, alpha: f32, channel: f32) -> f32 {
  if channel < 2.5 { return color[u32(clamp(channel, 0.0, 2.0))]; }
  if channel < 3.5 { return luminance(color); }
  if channel < 4.5 { return alpha; }
  return select(0.0, 1.0, channel < 5.5);
}

fn wipe_keep(value: f32, completion: f32, softness: f32) -> f32 {
  if completion <= 0.0 { return 1.0; }
  if completion >= 1.0 { return 0.0; }
  let feather = min(softness, min(completion, 1.0 - completion));
  if feather <= 0.0 { return step(completion, value); }
  return smoothstep(completion - feather, completion + feather, value);
}

fn angular_wipe(uv: vec2f, resolution: vec2f, effect: EffectOp) -> f32 {
  let delta = (uv - vec2f(0.5)) * resolution;
  let direction = select(1.0, -1.0, effect.p0.x > 0.5);
  let start = select(delta.x, 1.0, all(delta == vec2f(0.0)));
  let angle = fract((atan2(delta.y, start) - effect.header.z) * direction / 6.2831853);
  return wipe_keep(angle, effect.header.y, effect.header.w / 6.2831853);
}

fn card_width(cell: vec2f, effect: EffectOp) -> f32 {
  let stagger = min(effect.p0.x, 0.95);
  let delay = hash(cell + vec2f(effect.p0.y)) * stagger;
  let flip = clamp((effect.header.y - delay) / (1.0 - stagger), 0.0, 1.0);
  return cos(flip * 3.14159265);
}

// The planner supplies layer displacements at thirds of the exposure window.
// Inverse translation reprojects the current premultiplied image at each tap.
fn translated_sample(uv: vec2f, effect: EffectOp, progress: f32, resolution: vec2f) -> vec4f {
  let first = effect.p0.yz;
  let second = vec2f(effect.p0.w, effect.p1.x);
  let third = effect.p1.yz;
  let t = progress * 3.0;
  var delta = first * t;
  if t > 2.0 {
    delta = mix(second, third, t - 2.0);
  } else if t > 1.0 {
    delta = mix(first, second, t - 1.0);
  }
  let source = uv - delta / resolution;
  if any(source < vec2f(0.0)) || any(source > vec2f(1.0)) { return vec4f(0.0); }
  return textureSampleLevel(hdr_scene, linear_sampler, source, 0.0);
}

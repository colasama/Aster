

fn hue_color(angle: f32) -> vec3f {
  return 0.5 + 0.5 * cos(angle + vec3f(0.0, 4.188790, 2.094395));
}

fn hue_rotate(color: vec3f, angle: f32) -> vec3f {
  let axis = normalize(vec3f(1.0));
  return color * cos(angle) + cross(axis, color) * sin(angle) + axis * dot(axis, color) * (1.0 - cos(angle));
}

fn rgb_hue(color: vec3f) -> f32 {
  let maximum = max(color.r, max(color.g, color.b));
  let minimum = min(color.r, min(color.g, color.b));
  let chroma = maximum - minimum;
  if chroma < 0.000001 {
    return 0.0;
  }
  var sector = (color.g - color.b) / chroma;
  if maximum == color.g {
    sector = 2.0 + (color.b - color.r) / chroma;
  } else if maximum == color.b {
    sector = 4.0 + (color.r - color.g) / chroma;
  }
  return fract(sector / 6.0 + 1.0) * 6.283185;
}

fn sample_lut_tetrahedral(coordinate: vec3f) -> vec3f {
  let dimensions = textureDimensions(lut_texture, 0);
  let scaled = clamp(coordinate, vec3f(0.0), vec3f(1.0)) * vec3f(dimensions - vec3u(1u));
  let low = vec3u(floor(scaled));
  let high = min(low + vec3u(1u), dimensions - vec3u(1u));
  let fraction = fract(scaled);
  // Choose the two intermediate corners of the enclosing tetrahedron.
  let largest = max(max(fraction.x, fraction.y), fraction.z);
  let smallest = min(min(fraction.x, fraction.y), fraction.z);
  let middle = max(min(fraction.x, fraction.y), min(max(fraction.x, fraction.y), fraction.z));
  let first = select(low, high, fraction >= vec3f(largest));
  let second = select(low, high, fraction >= vec3f(middle));
  let a = textureLoad(lut_texture, vec3i(low), 0).rgb;
  let b = textureLoad(lut_texture, vec3i(first), 0).rgb;
  let c = textureLoad(lut_texture, vec3i(second), 0).rgb;
  let d = textureLoad(lut_texture, vec3i(high), 0).rgb;
  return a + largest * (b - a) + middle * (c - b) + smallest * (d - c);
}

fn hue_distance(angle: f32, center: f32) -> f32 {
  return abs(fract((angle - center) / 6.2831853 + 0.5) - 0.5) * 6.2831853;
}

fn rgb_hsl(color: vec3f) -> vec3f {
  let rgb = clamp(color, vec3f(0.0), vec3f(1.0));
  let high = max(rgb.r, max(rgb.g, rgb.b));
  let low = min(rgb.r, min(rgb.g, rgb.b));
  let lightness = (high + low) * 0.5;
  let saturation = (high - low) / max(1.0 - abs(2.0 * lightness - 1.0), 0.000001);
  return vec3f(rgb_hue(rgb), saturation, lightness);
}

fn hsl_rgb(hsl: vec3f) -> vec3f {
  let phase = fract(vec3f(hsl.x / 6.2831853) + vec3f(0.0, 2.0 / 3.0, 1.0 / 3.0));
  let primary = clamp(abs(phase * 6.0 - vec3f(3.0)) - vec3f(1.0), vec3f(0.0), vec3f(1.0));
  let lightness = clamp(hsl.z, 0.0, 1.0);
  let chroma = (1.0 - abs(2.0 * lightness - 1.0)) * clamp(hsl.y, 0.0, 1.0);
  return lightness + (primary - vec3f(0.5)) * chroma;
}

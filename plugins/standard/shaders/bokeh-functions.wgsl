

fn bokeh_field(mode: f32, uv: vec2f, center: vec2f, frame_aspect: f32, source_luminance: f32) -> f32 {
  if mode < 0.5 {
    return clamp(source_luminance, 0.0, 1.0);
  }
  let delta = (uv - center) * vec2f(frame_aspect, 1.0);
  if mode < 1.5 {
    return clamp(abs(delta.y) * 2.0, 0.0, 1.0);
  }
  return clamp(length(delta), 0.0, 1.0);
}

// Advance the sunflower spiral by one golden angle without per-tap trigonometry.
const BOKEH_ROTATION = mat2x2f(-0.73736888, 0.67549029, -0.67549029, -0.73736888);

fn bokeh_coc(depth: f32, focus: f32, range: f32, sign: f32, radius: f32) -> f32 {
  let mapped = select(depth, 1.0 - depth, sign < 0.0);
  return clamp((mapped - focus) / range, -1.0, 1.0) * radius;
}

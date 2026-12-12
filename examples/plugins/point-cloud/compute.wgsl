struct AsterGeneratorContext {
  resolution: vec2f, composition_time: f32, local_time: f32,
  frame_duration: f32, reserved_time: f32, instance_count: u32, instance_seed: u32,
  layer_position_opacity: vec4f, layer_rotation: vec4f, layer_scale: vec4f,
  camera_position: vec4f, camera_rotation: vec4f, camera_projection: vec4f,
  composition: vec4f, ids: vec4u,
  camera_right: vec4f, camera_down: vec4f, camera_forward: vec4f,
}
struct AsterGeneratorParameters { values: array<vec4f, 128> }
struct AsterDrawIndirect {
  vertex_count: u32, instance_count: atomic<u32>, first_vertex: u32, first_instance: u32,
}
struct PointRecord { position: vec4f }

@group(0) @binding(0) var<uniform> aster_context: AsterGeneratorContext;
@group(0) @binding(1) var<uniform> aster_parameters: AsterGeneratorParameters;
@group(0) @binding(2) var<storage, read_write> aster_instances: array<PointRecord>;
@group(0) @binding(3) var<storage, read_write> aster_draw: AsterDrawIndirect;

fn hash(value: u32) -> f32 {
  var state = value * 747796405u + 2891336453u;
  state = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  state = (state >> 22u) ^ state;
  return f32(state) / 4294967295.0;
}

// Project once per point. The six billboard vertices share this center.
fn center_clip(local: vec3f) -> vec4f {
  let composition = aster_context.composition.xy;
  if all(aster_context.layer_rotation == vec4f(0.0)) {
    let xy = aster_context.layer_position_opacity.xy + local.xy * (aster_context.layer_scale.xy * 0.01);
    let ndc = xy / composition * 2.0 - 1.0;
    return vec4f(ndc.x, -ndc.y, 0.5, 1.0);
  }
  let angle = radians(aster_context.layer_rotation.xyz);
  let c = cos(angle);
  let s = sin(angle);
  var point = local * aster_context.layer_scale.xyz * 0.01;
  point = vec3f(point.x, point.y * c.x - point.z * s.x, point.y * s.x + point.z * c.x);
  point = vec3f(point.x * c.y + point.z * s.y, point.y, point.z * c.y - point.x * s.y);
  point = vec3f(point.x * c.z - point.y * s.z, point.x * s.z + point.y * c.z, point.z);
  let world = point + aster_context.layer_position_opacity.xyz;
  if aster_context.layer_rotation.w < 0.5 {
    let ndc = world.xy / composition * 2.0 - 1.0;
    return vec4f(ndc.x, -ndc.y, 0.5, 1.0);
  }
  let relative = world - aster_context.camera_position.xyz;
  let depth = dot(relative, aster_context.camera_forward.xyz);
  if depth < 0.1 { return vec4f(0.0, 0.0, -1.0, 1.0); }
  let projection = aster_context.camera_projection;
  let scale = select(projection.w / depth, composition.y / max(projection.z, 1.0), projection.x > 0.5);
  let view = vec2f(dot(relative, aster_context.camera_right.xyz), -dot(relative, aster_context.camera_down.xyz));
  return vec4f(view * scale * 2.0 / composition, 0.5, 1.0);
}

@compute @workgroup_size(256)
fn compute_main(@builtin(global_invocation_id) id: vec3u) {
  if id.x >= aster_context.instance_count { return; }
  let a = hash(id.x * 3u + 1u);
  let b = hash(id.x * 3u + 2u);
  let z = a * 2.0 - 1.0;
  let ring = sqrt(max(0.0, 1.0 - z * z));
  let angle = b * 6.28318530718 + aster_context.local_time * 0.2;
  let radius = aster_parameters.values[1].x * aster_context.composition.y * 0.5;
  // Every invocation emits one point. Publish the indirect count only once.
  if id.x == 0u { atomicStore(&aster_draw.instance_count, aster_context.instance_count); }
  let local = vec3f(cos(angle) * ring, sin(angle) * ring, z) * radius;
  aster_instances[id.x].position = center_clip(local);
}

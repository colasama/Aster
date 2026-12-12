
      case 106u: {
        active_pixel_mask = effect_mask_value(effect, input.uv, resolution);
      }
      case 107u: {
        active_pixel_mask = 1.0;
      }
      default: {}
    }
    if active_pixel_mask != 1.0 && code != 106u && code != 107u {
      color = mix(color_before_effect, color, active_pixel_mask);
      alpha = mix(alpha_before_effect, alpha, active_pixel_mask);
    }
  }

  if settings.finish.x != 0.0 {
    let centered = uv * 2.0 - vec2f(1.0);
    color *= 1.0 - settings.finish.x * smoothstep(0.18, 1.2, dot(centered, centered));
  }
  if settings.finish.y != 0.0 {
    let noise = hash(input.position.xy + vec2f(effect_time * 91.7)) - 0.5;
    color += noise * settings.finish.y;
  }
  if linear_output {
    return vec4f(max(color, vec3f(0.0)) * alpha, alpha);
  }
  return vec4f(linear_to_srgb(color) * alpha, alpha);
}

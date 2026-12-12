use std::time::Duration;

use aster_render::NativeBackend;

use super::NativeOptions;

impl NativeOptions {
    pub(super) fn for_gpu_test(gpu_budget_bytes: u64, layer_cache_bytes: u64) -> Self {
        Self {
            backend: if cfg!(windows) {
                NativeBackend::Dx12
            } else if cfg!(target_os = "macos") {
                NativeBackend::Metal
            } else {
                NativeBackend::Vulkan
            },
            adapter_name: None,
            dxcompiler: None,
            gpu_budget_bytes,
            layer_cache_bytes,
            effect_pipeline_entries: 16,
            gpu_timestamps: false,
            effect_regions: true,
            timeout: Duration::from_secs(30),
        }
    }
}

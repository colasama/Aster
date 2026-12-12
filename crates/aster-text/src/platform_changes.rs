use std::sync::{
    Mutex, OnceLock,
    atomic::{AtomicU64, Ordering},
};

use notify::{RecommendedWatcher, RecursiveMode, Watcher};

use crate::{FontCatalog, FontDiscoveryConfig};

static GENERATION: AtomicU64 = AtomicU64::new(1);

impl FontCatalog {
    /// Independent of snapshots. Reading the generation never enumerates or hashes fonts.
    pub fn platform_generation() -> u64 {
        static WATCHER: OnceLock<Option<Mutex<RecommendedWatcher>>> = OnceLock::new();
        WATCHER.get_or_init(|| {
            #[cfg(target_os = "macos")]
            Self::observe_core_text();
            let mut watcher =
                notify::recommended_watcher(|event: notify::Result<notify::Event>| {
                    if !matches!(event, Ok(event) if event.kind.is_access()) {
                        GENERATION.fetch_add(1, Ordering::Release);
                    }
                })
                .ok()?;
            let mut paths = watcher.paths_mut();
            for root in FontDiscoveryConfig::platform_roots() {
                if root.is_dir() {
                    let _ = paths.add(&root, RecursiveMode::Recursive);
                }
            }
            let _ = paths.commit();
            Some(Mutex::new(watcher))
        });
        GENERATION.load(Ordering::Acquire)
    }

    /// Call at the CLI's main-thread command boundary, outside renderer locks.
    /// Distributed CoreText notifications use the main run loop, even in a
    /// command-line process. Service pending sources without waiting for new work.
    pub fn poll_platform_changes() -> u64 {
        #[cfg(target_os = "macos")]
        {
            use objc2_core_foundation::{CFRunLoop, kCFRunLoopDefaultMode};

            // The framework exports this immutable mode for the process lifetime.
            let mode = unsafe { kCFRunLoopDefaultMode };
            CFRunLoop::run_in_mode(mode, 0.0, false);
        }
        Self::platform_generation()
    }

    #[cfg(target_os = "macos")]
    fn observe_core_text() {
        use objc2_core_foundation::{
            CFDictionary, CFNotificationCenter, CFNotificationName,
            CFNotificationSuspensionBehavior,
        };
        use objc2_core_text::kCTFontManagerRegisteredFontsChangedNotification;
        use std::ffi::c_void;

        unsafe extern "C-unwind" fn changed(
            _: *mut CFNotificationCenter,
            _: *mut c_void,
            _: *const CFNotificationName,
            _: *const c_void,
            _: *const CFDictionary,
        ) {
            GENERATION.fetch_add(1, Ordering::Release);
        }

        for center in [
            CFNotificationCenter::local_center(),
            CFNotificationCenter::distributed_center(),
        ]
        .into_iter()
        .flatten()
        {
            // Both observer identity and callback outlive the process-wide registration.
            unsafe {
                center.add_observer(
                    std::ptr::addr_of!(GENERATION).cast(),
                    Some(changed),
                    Some(kCTFontManagerRegisteredFontsChangedNotification),
                    std::ptr::null(),
                    CFNotificationSuspensionBehavior::DeliverImmediately,
                );
            }
        }
    }
}

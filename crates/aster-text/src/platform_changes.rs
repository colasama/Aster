use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};

use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher, event::ModifyKind};

use crate::{FontCatalog, FontDiscoveryConfig};

static GENERATION: AtomicU64 = AtomicU64::new(1);
static REBIND: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
struct FontWatchPlan {
    watches: BTreeMap<PathBuf, RecursiveMode>,
    targets: Vec<PathBuf>,
}

impl FontWatchPlan {
    fn resolve(roots: impl IntoIterator<Item = PathBuf>) -> Self {
        let mut plan = Self::default();
        for root in roots {
            // Watch just the nearest existing parent, including while the font
            // directory exists. A replacement may have a different inode/handle.
            let Some(parent) = root.ancestors().skip(1).find(|path| path.is_dir()) else {
                continue;
            };
            let (Ok(base), Ok(suffix)) = (parent.canonicalize(), root.strip_prefix(parent)) else {
                continue;
            };
            let target = base.join(suffix);
            plan.watches
                .entry(base)
                .or_insert(RecursiveMode::NonRecursive);
            if target.symlink_metadata().is_ok_and(|meta| meta.is_dir()) {
                plan.watches
                    .insert(target.clone(), RecursiveMode::Recursive);
            }
            #[cfg(windows)]
            let target = PathBuf::from(target.as_os_str().to_ascii_lowercase());
            plan.targets.push(target);
        }
        plan
    }

    fn install(self) -> Option<RecommendedWatcher> {
        let Self { watches, targets } = self;
        let mut watcher = RecommendedWatcher::new(
            move |event: notify::Result<notify::Event>| {
                let mut rebind = true;
                if let Ok(event) = event
                    && !event.need_rescan()
                {
                    if event.kind.is_access() {
                        return;
                    }
                    let structural = matches!(
                        event.kind,
                        EventKind::Any
                            | EventKind::Create(_)
                            | EventKind::Remove(_)
                            | EventKind::Modify(ModifyKind::Name(_))
                    );
                    let mut changed = false;
                    rebind = false;
                    for path in event.paths {
                        #[cfg(windows)]
                        let path = PathBuf::from(path.as_os_str().to_ascii_lowercase());
                        for target in &targets {
                            changed |= path.starts_with(target);
                            rebind |= structural && target.starts_with(&path);
                        }
                    }
                    if !changed && !rebind {
                        return;
                    }
                }
                // Replacing a watcher can join its event thread. Defer that work
                // until the next generation read, never from its own callback.
                if rebind {
                    REBIND.store(true, Ordering::Release);
                } else {
                    GENERATION.fetch_add(1, Ordering::Release);
                }
            },
            Config::default().with_follow_symlinks(false),
        )
        .ok()?;
        let mut paths = watcher.paths_mut();
        for (path, mode) in watches {
            let _ = paths.add(&path, mode);
        }
        paths.commit().ok()?;
        Some(watcher)
    }
}

impl FontCatalog {
    /// The steady-state generation read needs no locks or filesystem operations.
    pub fn platform_generation() -> u64 {
        static WATCHER: OnceLock<Mutex<Option<RecommendedWatcher>>> = OnceLock::new();
        let watcher = WATCHER.get_or_init(|| {
            #[cfg(target_os = "macos")]
            Self::observe_core_text();
            Mutex::new(FontWatchPlan::resolve(FontDiscoveryConfig::platform_roots()).install())
        });
        if REBIND.load(Ordering::Acquire)
            && let Ok(mut watcher) = watcher.lock()
            && REBIND.swap(false, Ordering::AcqRel)
        {
            // Install before releasing the previous handles to cover concurrent
            // changes. One invalidation covers an entire mkdir / rename burst.
            if let Some(next) =
                FontWatchPlan::resolve(FontDiscoveryConfig::platform_roots()).install()
            {
                *watcher = Some(next);
            }
            GENERATION.fetch_add(1, Ordering::Release);
        }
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

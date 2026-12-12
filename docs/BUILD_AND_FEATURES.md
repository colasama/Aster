# Desktop Builds and Feature Flags

## Supported artifact workflow

The `Build desktop artifacts` GitHub Actions workflow runs for version tags (`v*`) and manual
dispatches. All four platform jobs start in parallel. Successful version-tag builds trigger
the separate preview publisher.

| Runner | Target | Bundles |
| --- | --- | --- |
| Ubuntu 22.04 | Linux x64 | AppImage and Debian package |
| Windows | Windows x64 | NSIS installer |
| macOS 15 | Apple Silicon (arm64) and Intel (x64) | DMG and ZIP per architecture |

CI caches the pnpm store and Rust build outputs per operating system. It caches compressed
FFmpeg assets by manifest and checks their pinned SHA-256 hashes before use. Each bundle job
uploads its installers, separate Studio and Render tarballs, and a `SHA256SUMS.txt` file under
an artifact name containing the commit SHA. The artifacts expire after 14 days. macOS preview
builds use ad-hoc signatures for the native tools and application. They run without hardened
runtime, Developer ID or notarization.

To publish the installers, include release notes at `docs/releases/<version>.md` in the
release commit and push its `v<version>` tag. **Publish desktop release** runs automatically after
that tag's artifact build succeeds. Manual artifact runs do not publish; the publisher also retains
its manual trigger accepting an existing tag and successful artifact run ID. Automatic publishing
accepts only successful push builds from this repository. The release workflow requires the tag and build to match,
combines the installer manifests and verifies the files once before uploading them.
It publishes the GitHub release only after all assets have uploaded to a draft.

To build from a Windows machine without configuring a macOS cross-toolchain:

1. Commit and push the desired source and workflow to GitHub. The workflow must also exist on the
   default branch for the manual trigger to appear.
2. Open **Actions → Build desktop artifacts → Run workflow**, select the branch, and run it.
3. After the platform bundles succeed, download `aster-macos-arm64-<sha>` (or
   `aster-macos-x64-<sha>`) from the run's **Artifacts** section. Each contains the DMG, ZIP, two
   standalone archives and checksums for one Mac architecture. You can download them without a
   local Mac, signing certificate or GitHub release.

Pull requests and pushes to `main` run `pnpm check` in the separate **CI** workflow.
Lefthook runs Biome and incremental TypeScript checks in parallel. Start **CI** manually
to also run Vitest, the three-platform Rust checks and the dependency policy check.
Locally, `pnpm check:full` runs the frontend and Rust checks in parallel for the host
platform. Rust checks include unit and integration tests. Use `cargo test --workspace --doc`
to run documentation examples separately.

Packaging and publishing run independently of CI. Each bundle job stages the pinned media
tools and runs `pnpm build`. Vite bundles renderer dependencies, TypeScript emits the
Electron host without type checking, and Cargo builds the native tools. Keep renderer-only
packages in `devDependencies` so electron-builder does not copy them into `app.asar` again.
The jobs write installer checksums without launching the application or running a sample export.

Build a local artifact using FFmpeg and FFprobe already available on PATH (or explicit
`ASTER_FFMPEG_PATH` / `ASTER_FFPROBE_PATH` paths):

```bash
pnpm install --frozen-lockfile
pnpm artifact:build
```

To choose only platform-appropriate bundles:

```bash
pnpm artifact:build -- --linux AppImage deb --x64
```

Use `--win nsis --x64` on Windows, or `--mac dmg zip --arm64` on an Apple Silicon Mac. Local builds
must use media tools and a Rust host toolchain matching the selected architecture. To use the same
pinned media tools as CI for a native build, run these commands instead:

```bash
pnpm install --frozen-lockfile
pnpm artifact:download-ffmpeg
pnpm build
pnpm exec electron-builder --config scripts/electron-builder.ts --publish never
```

`artifact:prepare-ffmpeg` and `artifact:build` replace downloaded tools with local executables.
For macOS CI, `pnpm artifact:download-ffmpeg --target darwin-<arch>` stages the matching tools.
Cross-architecture staging skips the execution probe. Set `ASTER_NATIVE_ARCH` to `arm64` or
`x64` to compile all four Rust executables and the Node addon for the same Apple target.
Use `--mac dmg zip --arm64` or `--mac dmg zip --x64` when packaging.

The About dialog and packaged application version include the current Git commit's short hash,
for example `0.2.1+29ead88`. The same version appears in installer filenames, application logs,
and diagnostic exports. `scripts/electron-builder.ts` supplies this version to Vite and the
packager without modifying the source package version. Native numeric build versions retain the
public version for platform compatibility. Builds require a Git checkout and read its current HEAD;
uncommitted changes are included in the build but are not represented by the hash.

## MP4 encoder dependency

The MP4 path launches an FFmpeg executable from Electron's main process. Development resolves
`ASTER_FFMPEG_PATH` first and otherwise uses `ffmpeg`/`ffmpeg.exe` from `PATH`. `pnpm artifact:build`
validates that executable, copies it into the ignored `build/ffmpeg` staging directory, records its
source/version, and packages it as `resources/bin/ffmpeg` (or `ffmpeg.exe`). Packaged applications
always prefer that controlled copy before applying the development fallback.

CI uses `scripts/ffmpeg-downloads.json` to pin individual compressed binaries, license text, and build
information. Windows/Linux use the `eugeneware/ffmpeg-static` `b6.1.1` release; macOS uses Martin Riedl's
dated 9.0.2 builds for Intel and Apple Silicon. Asset hashes are the immutable identity. The downloader
rejects binaries configured with `--enable-nonfree` before staging either architecture.
`ffmpeg-source.json` records the actual version and full build configuration reported by both tools.
`ffmpeg-download.json` records the upstream URL, asset hashes, and explicit `gpl-preview` flavor.
These manifests and upstream notices are shipped beside the executables. The macOS downloads stage
per-architecture executables, so the bundled media tools have no Homebrew library dependencies. No
new npm dependency is required.

The preview flavor includes GPL-enabled FFmpeg with `libx264`, which the current software export
fallback requires. It is separate from the planned LGPL-only stable distribution policy and is not
approval for a stable release. Release promotion still requires the source/license and codec review
described in `MEDIA_BACKENDS.md`. Hosted runners validate software export; NVENC remains a runtime
probe and requires a suitable GPU/driver for hardware validation.

Artifact producers remain responsible for the selected FFmpeg distribution and its licenses. Release
automation must use a reproducible platform-specific `ASTER_FFMPEG_PATH`, publish its configuration
and licenses, verify NVENC and software fallback probes, and pass the codec/legal gates in
`MEDIA_BACKENDS.md`. Missing or non-executable FFmpeg fails artifact preparation and produces an
actionable export error at runtime; MP4 jobs never silently fall back to PNG.

## MVP feature-flag policy

Aster ships one product configuration during the MVP. GPU-first rendering, AI operation planning,
and native WGSL plugins are core product behavior, not optional editions. Keeping them in one tested
configuration avoids a combinatorial build matrix and prevents partially working releases.

The Electron shell and `aster-desktop-bridge` currently define no product feature flags. Development
and packaged builds use the same command surface; packaging changes only asset locations and the
Electron loading URL. The manual CI run and `pnpm check:rust` use `--all-features` for Clippy
and tests to cover crate-local features.

New flags must meet all of these requirements:

1. They remove a meaningful dependency, enforce a security boundary, or select platform code that
   cannot be chosen at runtime.
2. Both enabled and disabled states have automated coverage, or the flag becomes part of the sole
   production configuration.
3. They do not preserve legacy project schemas. The MVP project format is allowed to break, and old
   documents are rejected instead of selecting compatibility code through a feature flag.
4. They are declared at the narrowest owning crate and propagated explicitly by the desktop crate.
5. They are documented here and included in the artifact workflow when they affect shipped builds.

Experiments that do not change dependencies or security boundaries should use typed runtime
settings with a safe default. Incomplete functionality stays off the main branch instead of being
hidden behind long-lived boolean environment variables. This keeps production behavior observable,
testable, and easy to remove after the MVP stabilizes.

## 0.2.1 automation artifacts

Artifact preparation now validates and stages both FFmpeg and FFprobe. `ASTER_FFPROBE_PATH` overrides
the probe executable; otherwise preparation searches beside FFmpeg and then PATH. Their provenance
is recorded in `build/ffmpeg/ffmpeg-source.json`. Packaged reference tools use `resources/bin`.
The MCP stdio adapter is compiled into `dist-electron/electron/automation-mcp.js`; see
[External Automation](AUTOMATION.md) for source and installed-client launch configuration.

## Independent Studio and Render distributions

Run `node scripts/package-studio.mjs <new-directory>` to build a relocatable Studio directory.
It includes the source compiler, TypeScript declarations, QuickJS, MCP service, native tools,
FFmpeg and FFprobe. Install Node 22.16 or later on PATH for the two launchers in `bin`.
The equivalent direct Node entry points are `studio/electron/author-cli.js` and
`studio/electron/automation-mcp.js`. The desktop installer ships the same Studio entry points
under its resources directory with a private Node runtime. For desktop packaging use the
official Node distribution with its license file, or set `ASTER_STUDIO_NODE` to the absolute
path to a matching target Node executable. Neither launcher requires Electron.

`bin/aster-mcp --background` owns a separate project session and queue over stdio. Without
that switch the adapter connects to the authorized desktop automation endpoint.
`bin/aster-cli preview` evaluates all requested times in one native session. The renderer
crops and measures images and draws timestamps before returning PNGs. Export uses the same
frozen job builder and output admission as the desktop queue. CLI publication requires a new
destination. See [TypeScript projects](SOURCE_PROJECTS.md) for more commands.

Run `node scripts/package-studio.mjs --render-only <new-directory>` to distribute just the
native renderer and media tools. For example, create a bundle with Studio, then run the
second command from the Render directory without Node or Electron.

```sh
bin/aster-cli freeze /projects/iris --out /exports/iris
bin/aster-render-cli export --project /exports/iris --frozen --composition iris \
  --ffmpeg bin/ffmpeg --ffprobe bin/ffprobe --format png --out /exports/frame.png
```

A bundle carries `project.json`, collected assets and `render-manifest.json`. The versioned
manifest records the project SHA-256, composition clocks, linear HDR to sRGB display pipeline,
locale, media digests by source and sequence frame, selected font faces per layer, and generator
identities. Embedded fonts travel with the project. System fonts must resolve to the recorded
faces on the destination. The manifest grants no local file or plugin permissions. To use
external generators, run `aster-cli save`, then `aster-render-cli freeze --project <directory>
--composition <id> --plugin <approved-plugin.toml>` for each bundle, repeating `--plugin` as
needed. Supply those approved manifests as the `plugins` array in the export `--request` JSON
file. The `--frozen` check rejects missing or changed dependencies before rendering.

Run `node scripts/verify-studio.mjs <studio-directory> [render-directory]` on a physical
Metal, Vulkan or Direct3D 12 host to validate an installation. The check creates a temporary
source project, runs background MCP edits and a contact sheet, then compares a CLI PNG with
the frozen native export byte for byte. It prints the adapter and pixel digest on success.
Exit 2 with `gpu_unavailable` indicates that all three render paths rejected the host without
publishing output. This is a blocked hardware check. A software-only container cannot qualify.

## macOS native renderer

macOS desktop builds include the Metal preview and VideoToolbox H.264 export backends.
Xcode Command Line Tools provide the linker and Apple framework SDKs. `aster-macos` uses the
`objc2` framework bindings for IOSurface, Metal, CoreVideo, CoreMedia and VideoToolbox, with
`mach2` for port transport. `pnpm electron:compile` builds the same crate as a Rust `cdylib`
with its optional `node-addon` feature and copies it into `dist-electron/native`. The stable
Node-API symbols are resolved from Electron at module load; no Objective-C++, `cc`, node-gyp
or Node header download is needed. The addon is unpacked and signed with the application.
Set `ASTER_NATIVE_ARCH=arm64` or `x64` to select its Cargo target; install that Rust target first.

Build an unsigned Apple Silicon app on a Mac:

```bash
pnpm artifact:download-ffmpeg
pnpm build
pnpm exec electron-builder --config scripts/electron-builder.ts --dir --mac --arm64 --publish never -c.mac.identity=- -c.mac.hardenedRuntime=false
```

Build the
addon and Rust binaries on the target architecture; the command above produces Apple Silicon
output in `release/mac-arm64/Aster.app`. Use `--x64` only with matching Intel native binaries.

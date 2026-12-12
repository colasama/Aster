<p align="center">
  <img src="assets/aster-banner.svg" alt="Aster" width="100%">
</p>

<p align="center">
  <a href="https://github.com/colasama/Aster/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-GitHub_Actions-52525b?style=flat-square&amp;labelColor=27272a" alt="CI: GitHub Actions"></a>
  <a href="https://github.com/colasama/Aster/actions/workflows/build-artifacts.yml"><img src="https://img.shields.io/badge/Builds-Windows_%7C_macOS_%7C_Linux-52525b?style=flat-square&amp;labelColor=27272a" alt="Desktop builds: Windows, macOS, Linux"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-MPL--2.0-52525b?style=flat-square&amp;labelColor=27272a" alt="License: MPL-2.0"></a>
  <a href="DISTRIBUTION.md"><img src="https://img.shields.io/badge/Status-In_Development-52525b?style=flat-square&amp;labelColor=27272a" alt="Status: In development"></a>
</p>

<p align="center">
  <a href="../Cargo.toml"><img src="https://img.shields.io/badge/Rust-52525b?style=flat-square&amp;logo=rust&amp;logoColor=white" alt="Rust"></a>
  <a href="../tsconfig.json"><img src="https://img.shields.io/badge/TypeScript-52525b?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
  <a href="BUILD_AND_FEATURES.md"><img src="https://img.shields.io/badge/Electron-52525b?style=flat-square&amp;logo=electron&amp;logoColor=white" alt="Electron"></a>
  <a href="ARCHITECTURE.md"><img src="https://img.shields.io/badge/WebGPU-52525b?style=flat-square" alt="WebGPU"></a>
  <a href="AUTOMATION.md"><img src="https://img.shields.io/badge/MCP-52525b?style=flat-square" alt="MCP"></a>
</p>


<p align="center">
  Aster is an AI-native & GPU-first motion graphics and compositing editor.
</p>

<p align="center">
  <img src="assets/aster-gpu-demo.gif" alt="Aster editor with real-time GPU previews">
</p>

> [!WARNING]
> Aster is under heavy development and is not yet production-ready. Expect breaking changes,
> incomplete features, and rough edges.

## Getting Started

Install Git, Node.js 22.16 or later, pnpm 10.15.0, and Rust 1.97.1 through rustup, including the native
C/C++ build tools required by Rust on your platform. The Rust toolchain is pinned in
[rust-toolchain.toml](../rust-toolchain.toml).

```bash
git clone https://github.com/colasama/Aster.git
cd Aster
pnpm install --frozen-lockfile
pnpm dev
```

The first launch compiles the Rust desktop bridge and Electron bundle, then opens the editor.
Use a WebGPU-capable GPU and current graphics drivers for GPU rendering.

MP4 export and reference-media analysis require FFmpeg and FFprobe. Make them available on
`PATH`, or set `ASTER_FFMPEG_PATH` and `ASTER_FFPROBE_PATH` before starting Aster.

## Create with TypeScript

Open [Blue Hour](../examples/source) as a project folder or save a new desktop project into an
empty folder. The **Code** panel follows timeline selections and writes edits back to source.
Use the CLI for scoped inspection, validation and GPU previews.

```bash
pnpm build
pnpm -s aster init ./intro
pnpm -s aster inspect ./intro --layer title
pnpm -s aster check ./intro
pnpm -s aster preview ./intro --at 0,0.25,1 --out intro.png
pnpm -s aster render ./intro --at 1 --out frame.png
```

[Studio](BUILD_AND_FEATURES.md#independent-studio-and-render-distributions) runs the CLI and
MCP with Node, without a desktop installation. The smaller Render distribution runs frozen
projects with the native tools alone. Both use the Rust GPU renderer.

See [TypeScript projects](SOURCE_PROJECTS.md) for reusable scenes, automatic writeback,
conflict handling and export commands.

## Connect Your AI

### Connect an external AI through MCP

1. Start the Aster desktop editor.
2. Open **Preferences → MCP**, enable MCP, and select **Copy client configuration**.
3. Add the copied server entry to your AI client's MCP settings, using that client's configuration
   format. The client must support local MCP servers over stdio.
4. Connect the client and ask: **Read the active composition and list its layers.**

Keep Aster running while using this connection. Your AI client manages its own model and credentials;
the Aster MCP connection does not require a model API key or token.

Add `--background` to start an independent project session over stdio.
See [External Automation](AUTOMATION.md) for source-checkout configuration, background sessions,
tools, and connection limits.

### Configure the built-in AI assistant

Open the desktop editor's **Aster Operator** panel and select **AI provider settings**.
Use an OpenAI-compatible Chat Completions service and a model that supports tool calling.

| Setting | Value |
| --- | --- |
| Endpoint | Your provider's API base URL, such as `https://provider.example/v1`. |
| Model | The exact model ID supplied by your provider. |
| API key | Your provider key, or leave empty to use `ASTER_AI_API_KEY` from Aster's environment. |
| Image input | Enable only when the selected model supports images. |
| Access mode | Start with **Review** to inspect proposed edits before accepting them. |

Remote endpoints must use HTTPS; local endpoints may use HTTP on `localhost` or a loopback address.
Try **Make the title spring in** with a text layer selected, then review and accept the proposed edits.

Keys entered in the panel stay in memory and are never stored in project files. Prompts, project
context, and requested previews may be sent to your configured provider. **Review** and **Agent**
modes require acceptance before applying edits; **Full Access** requires explicit activation and can
act without per-action approval. See [AI Operations](AI_OPERATIONS.md) and [Security](SECURITY.md).

## Development

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the complete desktop development environment. |
| `pnpm dev:web` | Start the browser editor without native desktop services or the Pi agent. |
| `pnpm check` | Run Biome and incremental TypeScript checks in parallel. |
| `pnpm check:full` | Also run Vitest, workspace rustfmt, Clippy with warnings as errors, and Rust tests. |
| `pnpm format` | Format frontend and Rust code. |
| `pnpm build` | Build production assets, the Electron bundle, and the Rust desktop bridge. |
| `pnpm bench:render` | Measure [native export and Electron preview](RENDER_PERFORMANCE.md) after building. |
| `pnpm artifact:build` | Build a platform installer using FFmpeg and FFprobe from your environment. |

Read [Architecture](ARCHITECTURE.md) for the project layout and
[Desktop Builds](BUILD_AND_FEATURES.md) for packaging and platform requirements.

## Contributing

1. Report a bug or discuss a larger change in
   [Issues](https://github.com/colasama/Aster/issues).
2. Fork the repository, create a focused branch, and set up the development environment above.
   The install step sets up Lefthook for staged files.
3. Make your changes and update affected documentation. Add tests only where the
   [development instructions](../AGENTS.md) call for them. Include before/after measurements
   for GPU or other hot-path changes.
4. Run `pnpm check` and the tests and builds relevant to your changes. After renderer changes,
   run `pnpm test:golden` to compare `tests/golden` cases with the committed reference images.
5. Use a gitmoji commit, such as `🐛 fix: preserve keyframe timing`, and open a pull request with
   the change's purpose and validation results.

Lefthook runs Biome and rustfmt on staged files at commit time. Pushes have no local checks.
Use `pnpm check:rust` for Rust changes or `pnpm check:frontend` for frontend changes.
This build opens only [v10 projects](PROJECT_FORMAT.md). See the
[plugin model](PLUGINS.md) for the bundled effect pack and installable plugin ABI.

Follow the [Contributing Guide](CONTRIBUTING.md), [Pull Request Template](../.github/PULL_REQUEST_TEMPLATE.md),
and [Code of Conduct](CODE_OF_CONDUCT.md). See the [dependency policy](DEPENDENCY_POLICY.md)
when adding or updating libraries.

## License

Aster is licensed under [MPL-2.0](../LICENSE). Dependencies retain their respective licenses; see
[Third-Party Licenses](THIRD_PARTY_LICENSES.md).

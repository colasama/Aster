# Aster Development Instructions

## Priorities

- Design GPU-first systems and keep frame data GPU-resident whenever practical.
- Favor predictable real-time performance, low interaction latency, and measurable behavior.
- Keep modules cohesive and loosely coupled. Split responsibilities before a file approaches an unmanageable size; do not create thousand-line source files.
- Prefer time-addressable evaluation (`evaluate(time)`) over frame-state-only updates.

## Validation

- Use Biome for frontend formatting and linting.
- Use lefthook to run the repository's frontend and Rust checks.
- Format Rust with `cargo fmt` and lint Rust with Clippy, treating warnings as errors.
- Run the relevant tests and builds before declaring work complete.

## Tests

- Do not add tests by default when adding a feature. Add one only for:
  - pure logic with non-obvious edge cases (animation evaluation, editing commands, project migration, protocol parsing);
  - code that protects user data (project save/load, autosave, render queue persistence);
  - security boundaries (path admission, asset protocol, IPC sender checks, permissions);
  - a regression test for a bug that actually happened.
- Do not write tests that render React components, assert menu contents or copy, or mock process orchestration step by step.
- Rendering correctness is covered by `pnpm test:golden`; run it after renderer changes and update references with `--update` only when the change is intended.
- Delete a test rather than rewriting it to pass when the behavior it pinned was intentionally changed.

## Frontend Aesthetics

- Do not place explanatory subtitles, eyebrow text, feature descriptions, or usage instructions beneath headings.
- Do not add supplementary copy; minimize unnecessary explanatory text wherever possible.

## Git

- Preserve unrelated user changes in the working tree.
- Use the gitmoji commit convention for every commit.
- Keep commits focused and describe the architectural intent in the commit body when it is not obvious.

## Documentation

- Keep architecture, project format, plugin ABI, and performance methodology documentation synchronized with implementation changes.
- Write project documentation and code comments in clear English unless a user-facing localization requires another language.

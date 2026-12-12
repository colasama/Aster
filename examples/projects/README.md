# Project fixtures

`minimal-golden.aster.json` is a self-contained v10 project with a static background and a
linearly animated disc. The 320×180 composition uses a rational frame rate of 60/1.

The renderer suite reads `tests/golden/projects` and compares output with the checked-in
backend references. Run it with `pnpm test:golden`.

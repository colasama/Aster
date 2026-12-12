# ADR 0006 — License check for notify 8.2.0

The `aster-text` maintainers own this exception. Remove it when the dependency changes
or by 2027-06-13, whichever comes first.

Aster uses `notify` to detect changes to installed fonts across desktop platforms.
Version 8.2.0 declares `CC0-1.0` and ships the corresponding `LICENSE-CC0` file.
Allow that combination in cargo-deny. A broader allowance could admit unrelated crates
without review, so the exception matches only the exact version in the lockfile.

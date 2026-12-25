# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- WCAG 2 audits measure hex fallbacks directly from their sRGB bytes. Reports retain full numeric precision for ratios and custom thresholds. A ratio of 4.499 now fails AA even if a display rounds it to 4.50.
- Compilation rejects empty or overlapping CSS variable names, including generated `-oklch` companions.
- Token names such as `__proto__` survive design token export. Missing references such as `constructor` are reported as missing tokens.

### Added

- Evenlab and Evenlch ([meetevenlab.vercel.app](https://meetevenlab.vercel.app)): `evenlab()` and `evenlch()` compile to `oklch()` in CSS and tokens, and both are spaces for `convertColor()` and `okcolor convert`. Audits report them as `evenlab_count`.
- The Vite plugin warns about `evenlab()` and `evenlch()` calls that cannot be compiled.
- Astro Starlight documentation site with API reference, benchmarks, and playground
- GitHub Actions workflows for CI, docs deployment, and automated releases
- GitHub issue and PR templates
- Documentation for scanner coverage, Vite virtual style handling, symlink-safe CLI traversal, local benchmarks, and Windows `rust-lld` test workaround
- Incremental token compiler for sRGB design tokens, Display P3 OKLCH expansion, grading/fitting/describe commands, Vite token output mode, and pair-based WCAG contrast reports

### Changed

- **Breaking:** `okcolor convert <color>` returns `evenlch()` instead of `oklch()` when `--to` is absent. Use `--to oklch` for the old output. The space argument of `convertColor()` is now optional, with the same default.
- **Breaking:** gradients without an interpolation space get `in oklab` and extra color stops that follow Evenlab blending, instead of `in oklch`. They look different: opposite hues blend straight instead of through the hues between them. Write `in oklch` in a gradient to keep the old look.
- `Scanner` performance: removed dead `O(N²)` line-tracking code
- `parse_color`: eliminated `to_lowercase()` allocation via `Cow<str>`
- `classify()`: eliminated double `try_match_color_at` call per color
- Hardened CSS scanning around selector functions, `@supports`/`@container` conditions, `@property` color registrations, escaped custom properties, gradients, and named-color property classification
- Updated benchmark/package-size claims to match the current WASM build and `npm pack --dry-run`
- Refactored token compiler architecture so Rust/WASM owns gamut and luminance math while TypeScript handles token orchestration, recipes, and reporting

## [1.0.1] - 2026-06-06

### Changed

- Renamed the CLI diagnostic command from `doctor` to `scope`.

## [1.0.0] - 2026-05-24

### Added

- Initial release
- WASM-powered OKLCH color converter with W3C-exact matrices
- Vite plugin for zero-config CSS transformation
- CLI with `audit`, `check`, and `doctor` commands
- Support for Hex, RGB, HSL, HWB, named colors, and `color(srgb ...)`
- Automatic gradient upgrade with `in oklch` interpolation
- `/* oklch-ignore */` escape hatch
- 122 Rust tests + 27 TypeScript tests, verified against Culori

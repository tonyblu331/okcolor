# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- The last color of a gradient is converted when the line after it is marked `oklch-ignore`.
- Thousands of unclosed parentheses, or deeply nested gradients, no longer stall or crash the engine.
- `okcolor convert "rgb(1 2 3 / 50%)"` no longer mistakes the color for a file path.
- `okcolor grade tokens.json --recipe <name>` uses the recipe.
- `audit`, `check` and `scope` accept a single file.
- `solid#fff` gets a space before the converted color, so the declaration stays valid.
- WCAG 2 audits measure hex fallbacks directly from their sRGB bytes. Reports retain full numeric precision for ratios and custom thresholds. A ratio of 4.499 now fails AA even if a display rounds it to 4.50.
- Compilation rejects empty or overlapping CSS variable names, including generated `-oklch` companions.
- Token names such as `__proto__` survive design token export. Missing references such as `constructor` are reported as missing tokens.

### Added

- `okcolor help --format json` describes every command, option and exit code.
- Evenlab and Evenlch ([meetevenlab.vercel.app](https://meetevenlab.vercel.app)): `evenlab()` and `evenlch()` compile to `oklch()` in CSS and tokens, and both are spaces for `convertColor()` and `okcolor convert`. Audits report them as `evenlabCount`.
- The Vite plugin warns about `evenlab()` and `evenlch()` calls that cannot be compiled.
- Astro Starlight documentation site with API reference, benchmarks, and playground
- GitHub Actions workflows for CI, docs deployment, and automated releases
- GitHub issue and PR templates
- Documentation for scanner coverage, Vite virtual style handling, symlink-safe CLI traversal, local benchmarks
- Incremental token compiler for sRGB design tokens, Display P3 OKLCH expansion, grading/fitting/describe commands, Vite token output mode, and pair-based WCAG contrast reports

### Changed

- **Breaking:** `okcolor convert <color>` returns `evenlch()` instead of `oklch()` when `--to` is absent. Use `--to oklch` for the old output. The space argument of `convertColor()` is now optional, with the same default.
- **Breaking:** gradients without an interpolation space get `in oklab` and extra color stops that follow Evenlab blending, instead of `in oklch`. They look different: opposite hues blend straight instead of through the hues between them. Write `in oklch` in a gradient to keep the old look.
- The engine is written in [Blood](https://github.com/anomalyco/blood) instead of Rust. It is 2 to 4 times faster on stylesheets with colors and about as fast on those without. Building it from source needs Blood 0.0.23 and Clang 18; installing the package does not.
- **Breaking:** `auditCss()` returns `legacyCount`, `hexCount` and so on instead of `legacy_count` and `hex_count`. `css` and `unique_count` are gone. The type `ScanResult` is now `CssAudit`.
- **Breaking:** the second argument of `transformCss()` and `auditCss()` is an options object: `{ ignoreComment: 'keep' }`.
- **Breaking:** `colorToOklch(color)` is now `convertColor(color, 'oklch')`. `convertColor()` throws a `TypeError` for an unknown space.
- **Breaking:** `@tonybonet/okcolor/browser` has one function, `loadOkColor()`, which resolves to the engine. It replaces `initOkColorBrowser()`, `isOkColorBrowserReady()` and the separate functions. The WASM file is now `okcolor.wasm`.
- **Breaking:** the type `OkColorTargetConfig` is now `TargetOptions`, and `describeColor()` always names its suggestion `expanded`.
- **Breaking:** the CLI exits with 2 when a command cannot run and 1 only when a check fails. Options that a command does not take are errors. With `--format json`, errors are JSON on stderr. `check` reports a `max` of `null` when no limit is set.
- **Breaking:** converting a token file to anything but `hex` or `oklch` is an error.
- Converted colors keep 16 significant digits of alpha, and none past 20 decimals.
- Gradients nested more than 8 deep are left as they are.
- Hardened CSS scanning around selector functions, `@supports`/`@container` conditions, `@property` color registrations, escaped custom properties, gradients, and named-color property classification
- Updated benchmark/package-size claims to match the current WASM build and `npm pack --dry-run`
- Refactored token compiler architecture so WASM owns gamut and luminance math while TypeScript handles token orchestration, recipes, and reporting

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

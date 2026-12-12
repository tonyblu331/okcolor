# okcolor handoff

Branch `codex/okcolor-safe-modernization` includes the contrast and token fixes, the angle and chroma work from a8ac348, and the Rust changes. No PR opened, no merge into main, no npm release.

Replaced the runtime pattern matcher with a compile-time name filter. Shared literal parsing now handles angle units, percentage chroma and fractional RGB. Dynamic channels and extended-range sRGB stay in CSS. The cache keys all three RGB channels independently of alpha. Gamut search works on the emitted five-decimal grid.

## Transform follow-up

The scanner now copies plain identifiers together and skips repeated function lookups. Gradient stops write to the output buffer directly. Fixed-point serialization preserves the decimal grid. The compiler keeps direction and interpolation in one gradient argument. When the first argument is an unresolved var() or env(), it leaves the interpolation method unspecified.

## Checks

Production build, ESLint, Clippy with warnings denied, 153 Rust tests, 171 TypeScript tests and 15 end-to-end tests passed locally. The package install tests used normal npm peer resolution with a warm cache. The decimal test covers 146,003 grid points.

Chromium 158, Firefox 162 and Playwright WebKit 27.2 each accepted **12/34 → 34/34** outputs using CSS.supports on background-image. This checks syntax only. The cases used red and blue stops for linear, radial and conic gradients and their repeating forms. Each family included default and explicit sRGB interpolation plus 11 total geometry variants across the three families.

Of 3,816 generated audit and transform comparisons per baseline, 3,814 matched exactly. The two changes are the lowercase and uppercase var() cases above. No unexplained changes.

## Measurements

Run `node bench/compare-wasm.mjs /path/to/baseline/dist dist` after building each revision with the same toolchain. Times in milliseconds are medians of three runs per baseline, each with nine alternating rounds of 30 transforms on roughly 16 KiB of repeated CSS. The P3 row measures 10,000 searches per round. Baselines were timed separately on a shared host, so candidate times vary. Small changes may reflect noise.

| Baseline | Workload | Before | After | Time change |
|---|---|---:|---:|---:|
| d3fb5d0 | mixed | 1.4255 | 0.7646 | -46.4% |
| d3fb5d0 | modern | 0.0735 | 0.0653 | -11.2% |
| d3fb5d0 | plain | 0.0609 | 0.0647 | +6.2% |
| d3fb5d0 | gradient | 1.3762 | 0.8585 | -37.6% |
| d3fb5d0 | 10k P3 | 9.9738 | 10.0111 | +0.4% |
| 5a8231a | mixed | 1.1936 | 0.7345 | -38.5% |
| 5a8231a | modern | 0.1432 | 0.0581 | -59.4% |
| 5a8231a | plain | 0.1487 | 0.0551 | -62.9% |
| 5a8231a | gradient | 1.2013 | 0.8410 | -30.0% |
| 5a8231a | 10k P3 | 19.1379 | 10.0282 | -47.6% |

Optimized WASM bytes, in revision order, were 226,954 → 127,381 → 127,374. The last change is effectively size neutral.

## Next action

Run CI and compare against real application stylesheets on a dedicated runner before merging. Verify rendered gradients with dynamic custom properties. No release has been published.

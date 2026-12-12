# okcolor handoff

Branch `codex/okcolor-safe-modernization` includes the contrast and token fixes, the angle and chroma work from a8ac348, and the Rust changes. No PR opened, no merge into main, no npm release.

Replaced the runtime pattern matcher with a compile-time name filter. Shared literal parsing now handles angle units, percentage chroma and fractional RGB. Dynamic channels and extended-range sRGB stay in CSS. The cache keys all three RGB channels independently of alpha. Gamut search works on the emitted five-decimal grid.

## Local checks

Production build, Clippy with warnings denied, 151 Rust, 162 TypeScript and 15 E2E tests passed. Consumer installs ran offline with legacy peer resolution. All 3,816 generated scan and audit comparisons agreed. These fixtures cover common inputs, not every intentional parsing change.

## Measurements

Run `node bench/compare-wasm.mjs /absolute/control/pkg /absolute/candidate/pkg` from the repo root after optimizing both builds. Rust 1.99.1, same compiler and optimizer for both WASM files. Baseline Rust sources from 5a8231a. Times are local medians of nine rounds, 30 transforms per round for approximately 16 KiB CSS. Shared host noise applies.

| Metric | Before | After | Change |
|---|---:|---:|---:|
| WASM bytes | 226954 | 127381 | -43.9% |
| npm pack dry-run bytes | 134041 | 93067 | -30.6% |
| 10,000 P3 searches, ms | 18.0464 | 10.3590 | -42.6% |
| Modern CSS, ms | 0.1383 | 0.0717 | -48.2% |
| Plain CSS, ms | 0.1450 | 0.0529 | -63.5% |
| Mixed CSS, ms | 1.5438 | 1.6649 | +7.8% |
| Gradient CSS, ms | 1.1844 | 1.3229 | +11.7% |

The npm baseline used the previous built distribution with Rust 1.90.0. Its size delta includes toolchain differences.

## Next action

Profile mixed and gradient transformations, especially output allocation and repeated function parsing. Repeat the comparison on an isolated runner before considering merge. Verify standard online peer installation and CI.

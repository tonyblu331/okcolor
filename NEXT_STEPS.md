# okcolor benchmark handoff

## Gradient and mixed CSS follow-up against 9dc2325

The transformer scans source text and rewrites color stops. Browsers render the gradient. The mixed and gradient fixtures respectively contain 768 and 1,026 literals and emit 30,976 and 42,408 ASCII bytes. A temporary diagnostic build that wrote fixed OKLCH text in place of conversion and formatting still took 0.379 ms versus 0.480 ms for gradients. This is an approximate control because output lengths and generated code differ.

Each distinct RGB vector goes through linearization, a 3×3 matrix, three signed cube roots, another 3×3 matrix and polar conversion. The cube roots prevent combining the matrices. A 16-entry per-transform table now reuses emitted text for equal opaque RGB triples. It compares all 192 channel bits and bypasses explicit alpha. The separate gamut solver reuses the hue vector for all chroma probes. Precision and grid spacing are unchanged.

Median of three local runs in milliseconds, pinned to one CPU. Reproduce using the commands below with BASE set to the 9dc2325 build, plus `node bench/hot-path.mjs "$BASE" dist`. The equal-count pair uses the same 768 literals. The distinct case cycles through 768 different hex values per file with warm caches.

| Workload | Before | After | Time change |
|---|---:|---:|---:|
| Mixed CSS | 0.4398 | 0.3521 | −19.9% |
| Gradients | 0.5085 | 0.3267 | −35.8% |
| Equal-count declarations | 0.3800 | 0.3297 | −13.2% |
| Equal-count gradient stops | 0.4123 | 0.3487 | −15.4% |
| Repeated hex stops | 0.3232 | 0.2672 | −17.3% |
| Distinct hex stops | 0.3521 | 0.3218 | −8.6% |
| P3 ceiling, 10,000 calls | 8.8158 | 5.6033 | −36.4% |
| Bootstrap | 4.1986 | 4.0404 | −3.8% |
| Bulma | 12.0440 | 11.4834 | −4.7% |
| Pico | 1.3969 | 1.4050 | +0.6% |
| GitHub Markdown | 0.4700 | 0.4617 | −1.8% |
| Normalize | 0.0589 | 0.0564 | −4.2% |

Native Rust release timings using the same mixed and gradient strings were 0.3465 → 0.2683 ms and 0.3834 → 0.2145 ms. Short modern CSS runs were noisy (+20.2% in the three-run comparison). A longer 51-round paired check measured modern at 0.0473 → 0.0469 ms and plain at 0.0470 → 0.0474 ms. Treat small differences as inconclusive.

WASM grew from 95,856 to 96,957 bytes. All 170,000 precision and 3,816 CSS comparisons matched. Local checks passed with 154 Rust, 174 TypeScript and 15 end-to-end tests, browser checks in three engines, lint, Clippy, type checking, build, docs, fixture and benchmark gates. Two benchmark rows exceeded the noise threshold. Follow-up branch prepared for GitHub CI and review. Next measure the first pass on larger unique palettes.

## Historical measurements against 18dff1b

The release build enforces a strict 100,000-byte ceiling after wasm-opt. The optimized module shrank from 127,374 to **95,856 bytes** (−24.7%) against 18dff1b. The npm tarball is about 72 KB. Node and browser exports keep their object shapes. Private wasm-bindgen chroma calls now return six binary64 values in place of JSON. Short decimal literals use exact integer accumulation followed by one division. Scientific notation and long literals use the host number parser after decimal syntax filtering.

### Full stylesheets

Median milliseconds per file, using the published CSS without preprocessing. Each measurement used four warm-up rounds followed by 16 alternating paired rounds. The benchmark checks byte equality of transformed CSS and audit output before timing. All ten checks passed.

| Stylesheet | Transform before → after | Time change | Audit before → after |
|---|---:|---:|---:|
| Bootstrap 5.3.3 | 7.2715 → 4.3651 | −40.0% | 4.9585 → 3.2325 |
| Bulma 1.0.2 | 20.0838 → 11.8813 | −40.8% | 15.4062 → 10.3449 |
| Pico 2.0.6 | 2.4523 → 1.4483 | −40.9% | 1.6835 → 1.1916 |
| GitHub Markdown 5.8.1 | 0.8654 → 0.4928 | −43.1% | 0.5969 → 0.4084 |
| Normalize 8.0.1 | 0.1065 → 0.0613 | −42.5% | 0.0920 → 0.0618 |

### Scanner and color math

Median of three paired benchmark runs in milliseconds. Each run used the median of nine alternating rounds. CSS cases use about 16 KiB. Linux, Node 24.24.0, Rust 1.99.1, AMD EPYC 9V74, pinned to one logical CPU on a shared host. Individual runs vary.

| Workload | 18dff1b | Candidate | Time change |
|---|---:|---:|---:|
| Plain | 0.0615 | 0.0456 | −25.9% |
| Modern | 0.0533 | 0.0493 | −7.5% |
| Mixed | 0.7769 | 0.4140 | −46.7% |
| Gradient | 0.8390 | 0.4676 | −44.3% |
| 10,000 P3 searches | 10.4420 | 8.4222 | −19.3% |

All 3,816 scanner comparisons and 170,000 seeded field and conversion comparisons matched. The latter cover 10,000 cases with five serialized color spaces and six fields for both fit and expansion. These samples do not establish exhaustive equivalence.

## Reproduction

Build 18dff1b in another worktree and set BASE to its absolute dist directory. Run from the repository root. The stylesheet benchmark emits file hashes and sample timings as JSON.

```sh
npm ci
npm run build
npm install --prefix .tmp/css --ignore-scripts --no-audit --no-fund bootstrap@5.3.3 bulma@1.0.2 @picocss/pico@2.0.6 github-markdown-css@5.8.1 normalize.css@8.0.1
node bench/stylesheets.mjs "$BASE" dist .tmp/css/node_modules
node bench/compare-wasm.mjs "$BASE" dist
node bench/precision.mjs "$BASE" dist
```

## Checks and next action

Local production build, 174 TypeScript tests, 153 Rust tests, 15 end-to-end tests, ESLint, Clippy, color gate and docs build passed. Check GitHub Actions for the exact PR head before merging. Publishing to npm is separate.

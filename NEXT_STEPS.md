# okcolor benchmark handoff

## Measurements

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

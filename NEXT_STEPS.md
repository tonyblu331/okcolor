# okcolor benchmark handoff

## Measurements

The engine moved from Rust to Blood. Median milliseconds of 60 alternating rounds against the last Rust build, on Linux with Node 22 on a shared host. Individual runs vary.

| Input | Transform before → after | Audit before → after |
|---|---:|---:|
| 3,000 rules, every color different | 5.35 → 2.44 | 5.57 → 1.67 |
| 3,000 rules, 40-color palette | 3.94 → 1.94 | 2.52 → 0.96 |
| 500 gradients | 5.85 → 1.40 | 0.34 → 0.10 |
| 3,000 rules without colors | 0.49 → 0.47 | 0.43 → 0.47 |
| `complex.css` | 0.68 → 0.23 | 0.32 → 0.11 |

The optimized module is 96.4 kB; the build fails above 100 kB.

## Reproduction

```sh
npm ci
npm run build:wasm
node bench/compare-builds.mjs before.wasm packages/core-wasm/build/okcolor.wasm complex.css
```

Both files must be Blood builds. The script checks that they give the same answers before it reports times.

## Next

Blood 0.0.23 is an early release. Update `VERSION` in `scripts/build-wasm.mjs` and the version and checksum in `.github/actions/setup/action.yml` together.

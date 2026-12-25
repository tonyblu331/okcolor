import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { linkEngine, type ColorMathPort, type ColorSpace, type CssAudit, type CssOptions, type Engine, type Oklch } from './engine.js'

/** Next to the code in the package, and in the build folder when running from source. */
const WASM_PATHS = ['./okcolor.wasm', '../packages/core-wasm/build/okcolor.wasm']

function readWasm(): Buffer {
  for (const path of WASM_PATHS) {
    try {
      return readFileSync(new URL(path, import.meta.url))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  const tried = WASM_PATHS.map((path) => fileURLToPath(new URL(path, import.meta.url)))
  throw new Error(`okcolor WASM not found. Tried: ${tried.join(', ')}. Run \`npm run build:wasm\` to build it.`)
}

let loaded: Engine | undefined

/** Runs `use` on the engine, which the first call starts. */
function withEngine<T>(use: (engine: Engine) => T): T {
  if (!loaded) {
    const { imports, start } = linkEngine()
    loaded = start(new WebAssembly.Instance(new WebAssembly.Module(readWasm() as BufferSource), imports))
  }
  try {
    return use(loaded)
  } catch (error) {
    // A crash leaves the engine's memory in an unknown state, so the next call starts a new one.
    if (error instanceof WebAssembly.RuntimeError) loaded = undefined
    throw error
  }
}

/** Rewrites legacy colors to OKLCH and gradients to follow Evenlab. Returns `css` itself when nothing changes. */
export function transformCss(css: string, options?: CssOptions): string {
  return withEngine((engine) => engine.transformCss(css, options))
}

/** Counts the colors in a stylesheet. */
export function auditCss(css: string, options?: CssOptions): CssAudit {
  return withEngine((engine) => engine.auditCss(css, options))
}

/** Converts one CSS color. `undefined` when `color` is not a literal color. */
export function convertColor(color: string, to?: ColorSpace): string | undefined {
  return withEngine((engine) => engine.convertColor(color, to))
}

/** WCAG relative luminance of 0xRRGGBB. */
export function srgbLuminance(rgb: number): number {
  return withEngine((engine) => engine.srgbLuminance(rgb))
}

/** WCAG relative luminance of an OKLCH color, which may lie outside sRGB. */
export function oklchLuminance(oklch: Oklch): number {
  return withEngine((engine) => engine.oklchLuminance(oklch))
}

/** The engine's gamut maths. */
export const wasmColorMath: ColorMathPort = {
  chromaMax: (l, h, gamut) => withEngine((engine) => engine.math.chromaMax(l, h, gamut)),
  inGamut: (oklch, gamut) => withEngine((engine) => engine.math.inGamut(oklch, gamut)),
  expandChroma: (oklch, gamut, amount) => withEngine((engine) => engine.math.expandChroma(oklch, gamut, amount)),
  fitGamut: (oklch, gamut) => withEngine((engine) => engine.math.fitGamut(oklch, gamut)),
}

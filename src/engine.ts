/** The typed side of the WASM engine. Runs in Node and in browsers. */

/** Spaces `convertColor` writes. Evenlch comes first because it is the default. */
export const COLOR_SPACES = ['evenlch', 'evenlab', 'oklch', 'hex', 'rgb', 'hsl', 'hwb'] as const
export type ColorSpace = (typeof COLOR_SPACES)[number]

export const GAMUTS = ['srgb', 'p3'] as const
export type Gamut = (typeof GAMUTS)[number]

export interface Oklch {
  /** Lightness from 0 to 1. */
  l: number
  c: number
  /** Hue in degrees. */
  h: number
}

export interface CssOptions {
  /** Text that keeps the colors on its line. `oklch-ignore`, in any letter case, when left out. */
  ignoreComment?: string
}

/** What a stylesheet contains. Ignored lines do not count. */
export interface CssAudit {
  /** Hex, rgb, hsl, hwb and named colors together. */
  legacyCount: number
  hexCount: number
  rgbCount: number
  hslCount: number
  hwbCount: number
  namedCount: number
  /** evenlab() and evenlch() calls. They compile to OKLCH and are not legacy colors. */
  evenlabCount: number
  gradientCount: number
}

export interface ChromaTransformResult {
  oklch: Oklch
  /** The most chroma this lightness and hue can have in the gamut. */
  cMax: number
  /** Near-grays keep their chroma, because their hue is noise. */
  neutralSkipped: boolean
}

/** Gamut maths. Pass your own to the token compiler to replace the engine's. */
export interface ColorMathPort {
  chromaMax(l: number, h: number, gamut: Gamut): number | undefined
  inGamut(oklch: Oklch, gamut: Gamut): boolean | undefined
  expandChroma(oklch: Oklch, gamut: Gamut, amount: number): ChromaTransformResult | undefined
  fitGamut(oklch: Oklch, gamut: Gamut): ChromaTransformResult | undefined
}

export interface Engine {
  transformCss(css: string, options?: CssOptions): string
  auditCss(css: string, options?: CssOptions): CssAudit
  convertColor(color: string, to?: ColorSpace): string | undefined
  /** WCAG relative luminance of 0xRRGGBB. */
  srgbLuminance(rgb: number): number
  /** WCAG relative luminance of an OKLCH color, which may lie outside sRGB. */
  oklchLuminance(oklch: Oklch): number
  math: ColorMathPort
}

/** The functions in `packages/core-wasm/wasm/exports.blood`. Text is a pointer and a length in bytes. */
interface EngineExports {
  memory: WebAssembly.Memory
  __wasm_call_ctors(): void
  blood_alloc(size: number, align: number): number
  blood_free(ptr: number, size: number): void
  okcolor_transform(css: number, cssLen: number, marker: number, markerLen: number): number
  okcolor_audit(css: number, cssLen: number, marker: number, markerLen: number): void
  okcolor_convert(color: number, colorLen: number, space: number): number
  okcolor_in_gamut(l: number, c: number, h: number, p3: number): number
  okcolor_chroma_max(l: number, h: number, p3: number): number
  okcolor_chroma(l: number, c: number, h: number, p3: number, amount: number): void
  okcolor_srgb_luminance(rgb: number): number
  okcolor_oklch_luminance(l: number, c: number, h: number): number
}

const ALIGN = 16
const encoder = new TextEncoder()
// Keeps a byte order mark, which is part of the author's file.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })

/**
 * Links the engine in two steps, so that Node can instantiate it at once and
 * browsers can do it while the file downloads.
 */
export function linkEngine(): { imports: WebAssembly.Imports; start(instance: WebAssembly.Instance): Engine } {
  let wasm: EngineExports
  let read: (bytes: Uint8Array) => void
  return {
    imports: {
      env: {
        // The engine reuses the memory after this call, so `read` must copy.
        okcolor_emit: (ptr: number, len: number) => read(new Uint8Array(wasm.memory.buffer, ptr >>> 0, len >>> 0)),
      },
    },
    start(instance) {
      wasm = instance.exports as unknown as EngineExports
      wasm.__wasm_call_ctors()
      return createEngine(wasm, (next) => {
        read = next
      })
    },
  }
}

function createEngine(wasm: EngineExports, onEmit: (read: (bytes: Uint8Array) => void) => void): Engine {
  /** Copies `text` into the engine for the length of one call. */
  function withText<T>(text: string, call: (ptr: number, len: number) => T): T {
    if (text === '') return call(0, 0)
    // A UTF-16 unit takes three bytes of UTF-8 at most.
    const size = text.length * 3
    const ptr = wasm.blood_alloc(size, ALIGN) >>> 0
    if (ptr === 0) throw new Error(`okcolor ran out of memory for ${text.length} characters`)
    try {
      return call(ptr, encoder.encodeInto(text, new Uint8Array(wasm.memory.buffer, ptr, size)).written)
    } finally {
      wasm.blood_free(ptr, size)
    }
  }

  function readText(call: () => number): string | undefined {
    let text = ''
    onEmit((bytes) => {
      text = decoder.decode(bytes)
    })
    return call() === 0 ? undefined : text
  }

  function readBytes(call: () => void): ArrayBuffer {
    let copy = new Uint8Array(0)
    onEmit((bytes) => {
      copy = bytes.slice()
    })
    call()
    return copy.buffer
  }

  function chroma({ l, c, h }: Oklch, gamut: Gamut, amount: number): ChromaTransformResult | undefined {
    if (!isColor(l, c, h) || !isGamut(gamut)) return undefined
    const [next, cMax, , skipped] = new Float64Array(
      readBytes(() => wasm.okcolor_chroma(l, c, h, Number(gamut === 'p3'), amount)),
    )
    return { oklch: { l, c: next!, h }, cMax: cMax!, neutralSkipped: skipped === 1 }
  }

  return {
    transformCss(css, { ignoreComment = '' } = {}) {
      const next = withText(ignoreComment, (marker, markerLen) =>
        withText(css, (ptr, len) => readText(() => wasm.okcolor_transform(ptr, len, marker, markerLen))),
      )
      return next ?? css
    },

    auditCss(css, { ignoreComment = '' } = {}) {
      const counts = withText(ignoreComment, (marker, markerLen) =>
        withText(css, (ptr, len) => readBytes(() => wasm.okcolor_audit(ptr, len, marker, markerLen))),
      )
      const [hex, rgb, hsl, hwb, evenlab, named, gradients] = new Uint32Array(counts) as unknown as number[]
      return {
        legacyCount: hex! + rgb! + hsl! + hwb! + named!,
        hexCount: hex!,
        rgbCount: rgb!,
        hslCount: hsl!,
        hwbCount: hwb!,
        namedCount: named!,
        evenlabCount: evenlab!,
        gradientCount: gradients!,
      }
    },

    convertColor(color, to = 'evenlch') {
      const space = COLOR_SPACES.indexOf(to)
      if (space < 0) throw new TypeError(`Unsupported space: ${to}. Use: ${COLOR_SPACES.join(', ')}`)
      return withText(color, (ptr, len) => readText(() => wasm.okcolor_convert(ptr, len, space)))
    },

    srgbLuminance: (rgb) => wasm.okcolor_srgb_luminance(rgb),
    oklchLuminance: ({ l, c, h }) => wasm.okcolor_oklch_luminance(l, c, h),

    math: {
      chromaMax(l, h, gamut) {
        if (!isColor(l, 0, h) || !isGamut(gamut)) return undefined
        return wasm.okcolor_chroma_max(l, h, Number(gamut === 'p3'))
      },
      inGamut({ l, c, h }, gamut) {
        if (!isColor(l, c, h) || !isGamut(gamut)) return undefined
        return wasm.okcolor_in_gamut(l, c, h, Number(gamut === 'p3')) === 1
      },
      expandChroma(oklch, gamut, amount) {
        return Number.isFinite(amount) ? chroma(oklch, gamut, Math.min(1, Math.max(0, amount))) : undefined
      },
      // A negative amount only brings the color into the gamut.
      fitGamut: (oklch, gamut) => chroma(oklch, gamut, -1),
    },
  }
}

function isColor(l: number, c: number, h: number): boolean {
  return l >= 0 && l <= 1 && c >= 0 && Number.isFinite(c) && Number.isFinite(h)
}

function isGamut(gamut: string): boolean {
  return (GAMUTS as readonly string[]).includes(gamut)
}

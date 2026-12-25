import { linkEngine, type Engine } from './engine.js'
export { COLOR_SPACES, GAMUTS } from './engine.js'
export type {
  ChromaTransformResult,
  ColorMathPort,
  ColorSpace,
  CssAudit,
  CssOptions,
  Engine,
  Gamut,
  Oklch,
} from './engine.js'

export const OKCOLOR_WASM_URL = new URL('./okcolor.wasm', import.meta.url).href

/** Where the engine comes from: its URL, a response, its bytes or a compiled module. */
export type OkColorWasmSource = string | URL | Response | BufferSource | WebAssembly.Module

let loading: Promise<Engine> | undefined

/**
 * Loads the engine once and resolves to it. Later calls share the first one,
 * and a failed load can be tried again.
 */
export function loadOkColor(source: OkColorWasmSource = OKCOLOR_WASM_URL): Promise<Engine> {
  loading ??= instantiate(source).catch((error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}

async function instantiate(source: OkColorWasmSource): Promise<Engine> {
  const { imports, start } = linkEngine()
  if (source instanceof WebAssembly.Module) return start(await WebAssembly.instantiate(source, imports))
  if (typeof source !== 'string' && !(source instanceof URL) && !(source instanceof Response)) {
    return start((await WebAssembly.instantiate(source, imports)).instance)
  }

  const response = source instanceof Response ? source : await fetch(source)
  if (!response.ok) throw new Error(`Cannot load the okcolor engine: ${response.status} for ${response.url}`)
  // Streaming needs the right MIME type, which some servers do not send.
  const streams = response.headers.get('content-type')?.startsWith('application/wasm')
  const { instance } = streams
    ? await WebAssembly.instantiateStreaming(response, imports)
    : await WebAssembly.instantiate(await response.arrayBuffer(), imports)
  return start(instance)
}

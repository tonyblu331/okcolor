export interface WasmChromaTransform {
  l: number
  c: number
  h: number
  cMax: number
  inGamut: boolean
  neutralSkipped: boolean
}

/** Field order matches chroma_values in the Rust engine. */
export function unpackChroma(values: Float64Array | undefined): WasmChromaTransform | undefined {
  if (!values) return undefined
  const [l, c, h, cMax, inGamut, neutralSkipped] = values
  return { l, c, h, cMax, inGamut: inGamut === 1, neutralSkipped: neutralSkipped === 1 }
}

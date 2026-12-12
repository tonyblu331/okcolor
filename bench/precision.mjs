import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
if (process.argv.length !== 4) throw Error('Provide a baseline build directory and the candidate directory')
const engines = []
for (const dir of process.argv.slice(2)) {
  const e = await import(pathToFileURL(resolve(dir, 'okcolor_core.js')).href)
  e.initSync({ module: readFileSync(dir + '/okcolor_core_bg.wasm') })
  engines.push(e)
}
const [baseline, next] = engines
let seed = 11,
  n = 0,
  diffs = 0
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
function check(a, b, description) {
  n++
  if (a !== b) {
    if (diffs < 4) console.log(description, a, b)
    diffs++
  }
}
for (let i = 0; i < 10000; i++) {
  const l = rand(),
    c = rand() * 0.4,
    h = rand() * 1080 - 540,
    alpha = rand(),
    g = i % 2 ? 'srgb' : 'p3'
  for (const name of ['fit_oklch_gamut', 'expand_oklch_chroma']) {
    const raw = baseline[name](l, c, h, g, alpha),
      a = typeof raw === 'string' ? JSON.parse(raw) : raw,
      b = next[name](l, c, h, g, alpha)
    for (const [j, k] of ['l', 'c', 'h', 'cMax', 'inGamut', 'neutralSkipped'].entries())
      check(+(ArrayBuffer.isView(a) ? a[j] : a[k]), b[j], name)
  }
  const input = [
    `hsl(${h} ${l * 100}% ${c * 200}% / ${alpha})`,
    `rgb(${l * 255} ${c * 255} ${alpha * 255} / ${l})`,
    `#${Math.floor(l * 2 ** 32)
      .toString(16)
      .padStart(8, '0')}`,
    `oklch(${l} ${c} ${h} / ${alpha})`,
  ][i % 4]
  for (const space of ['hex', 'hsl', 'hwb', 'rgb', 'oklch'])
    check(baseline.convert_color(input, space), next.convert_color(input, space), input)
}
console.log({ n, diffs })

if (diffs) process.exitCode = 1

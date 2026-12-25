// Compares two builds of the engine: the same answers, and how long each takes.
// node bench/compare-builds.mjs before.wasm after.wasm [stylesheet.css ...]
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { COLOR_SPACES, linkEngine } from '../src/engine.ts'

const [before, after, ...files] = process.argv.slice(2)
if (!after) throw new Error('Usage: node bench/compare-builds.mjs before.wasm after.wasm [stylesheet.css ...]')
const engines = [before, after].map((path) => {
  const { imports, start } = linkEngine()
  return start(new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path)), imports))
})

let seed = 11
const random = (max) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * max
let checks = 0
let differences = 0
function compare(name, run) {
  const [a, b] = engines.map((engine) => JSON.stringify(run(engine)))
  checks++
  if (a !== b && differences++ < 5) console.log(`${name}\n  before ${a}\n  after  ${b}`)
}

for (let i = 0; i < 20_000; i++) {
  const [l, c, h, alpha] = [random(1), random(0.4), random(1080) - 540, random(1)]
  const gamut = i % 2 ? 'srgb' : 'p3'
  const color = [
    `#${Math.floor(random(2 ** 32)).toString(16).padStart(8, '0')}`,
    `rgb(${l * 255} ${c * 255} ${alpha * 255} / ${l})`,
    `hsl(${h} ${l * 100}% ${c * 200}%)`,
    `oklch(${l} ${c} ${h} / ${alpha})`,
    `evenlch(${l} ${c} ${h})`,
  ][i % 5]
  for (const space of COLOR_SPACES) compare(`${color} in ${space}`, (engine) => engine.convertColor(color, space))
  compare(`expand ${l} ${c} ${h} ${gamut}`, ({ math }) => math.expandChroma({ l, c, h }, gamut, alpha))
  compare(`fit ${l} ${c} ${h} ${gamut}`, ({ math }) => math.fitGamut({ l, c, h }, gamut))
}

const hex = (i, step) => `#${((i * step) % 0x1000000).toString(16).padStart(6, '0')}`
const repeat = (count, rule) => Array.from({ length: count }, (_, i) => rule(i)).join('\n')
const sheets = {
  colors: repeat(3000, (i) => `.c${i}{color:${hex(i, 7919)};margin:0 auto;border:1px solid rgb(${i % 256},3,9)}`),
  palette: repeat(3000, (i) => `.p${i}{color:${hex(i % 40, 791900)};background:rgb(${i % 8} 3 9 / .5)}`),
  gradients: repeat(500, (i) => `.g${i}{background:linear-gradient(${hex(i, 79190)},#00f)}`),
  'no colors': repeat(3000, (i) => `.m${i}:hover{margin:0 auto;padding:${i}px;display:flex}`),
  ...Object.fromEntries(files.map((file) => [basename(file), readFileSync(file, 'utf8')])),
}

const ROUNDS = 30
const median = (times) => times.sort((a, b) => a - b)[ROUNDS / 2]
for (const [name, css] of Object.entries(sheets)) {
  for (const action of ['transformCss', 'auditCss']) {
    compare(`${action} ${name}`, (engine) => engine[action](css))
    const times = [[], []]
    for (let round = 0; round < ROUNDS; round++) {
      for (const n of round % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        engines[n][action](css)
        times[n].push(performance.now() - start)
      }
    }
    const [a, b] = times.map(median)
    const change = `${b > a ? '+' : ''}${((b / a - 1) * 100).toFixed(0)}%`
    console.log(`${name.padEnd(24)} ${action.padEnd(13)} ${a.toFixed(3)} -> ${b.toFixed(3)} ms  ${change}`)
  }
}

console.log(`${checks} comparisons, ${differences} different`)
if (differences) process.exitCode = 1

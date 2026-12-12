import fs from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
if (process.argv.length !== 4) throw new Error('Pass two build directories, baseline then candidate')
const engines = []
for (const dir of process.argv.slice(2)) {
  const engine = await import(pathToFileURL(resolve(dir, 'okcolor_core.js')).href)
  const wasm = fs.readFileSync(dir + '/okcolor_core_bg.wasm')
  engine.initSync({ module: wasm })
  console.log(dir, wasm.length)
  engines.push(engine)
}
let colors = [...fs.readFileSync('packages/core-wasm/src/named.rs', 'utf8').matchAll(/\("([a-z]+)",/g)].map((m) => m[1])
colors.push(
  '#fff',
  '#0000',
  '#012345',
  '#abcdef10',
  'rgb(100 22 33)',
  'hsl(64 21% 50%)',
  'hwb(50 30% 20%)',
  'color(srgb 0.12 0.5 0.7)',
  'rgba(255,0,0,.4)',
  'var(--red)',
  'oklch(0.5 0.1 120)',
)
let count = 0,
  changedSubstitutions = 0,
  fail = 0
for (const color of colors)
  for (const c of [color, color.toUpperCase()])
    for (const css of [
      'color: @;',
      '.é{background:linear-gradient(@, #333)}',
      '/* @ */.x{color:@}',
      '.tag{background:url(@);content:"@"}',
      '.x{color:@;/* oklch-ignore */}',
      '.x{--test:@;}',
    ]) {
      const input = css.replaceAll('@', c)
      for (const name of ['transform_css', 'audit_css']) {
        let [a, b] = engines.map((e) => e[name](input))
        if (
          a !== b &&
          name === 'transform_css' &&
          /^var\(/i.test(c) &&
          a.includes('linear-gradient(in oklch, ' + c + ',') &&
          b === a.replace('linear-gradient(in oklch, ', 'linear-gradient(')
        ) {
          changedSubstitutions++
        } else if (a !== b) {
          if (fail < 3) console.log(input, a, b)
          fail++
        }
        count++
      }
    }
console.log({ count, changedSubstitutions, fail })
if (fail) process.exitCode = 1
for (const [kind, css] of Object.entries({
  mixed: '.btn{color:red;background:#3498db;border:1px solid rgb(255 0 0)}',
  modern: '.btn{color:oklch(50% .15 222);background:var(--surface)}',
  plain: '.card{margin:2rem;padding:1rem;display:grid;gap:12px}',
  gradient: '.a{background:linear-gradient(red,blue,#abcdef)}',
})) {
  const input = css.repeat(Math.ceil(16384 / css.length))
  const results = [[], []]
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 2; j++) {
      const idx = (i + j) % 2,
        engine = engines[idx]
      const start = performance.now()
      for (let k = 0; k < 30; k++) engine.transform_css(input)
      results[idx].push((performance.now() - start) / 30)
    }
  console.log(
    kind,
    results.map((r) => r.sort((a, b) => a - b)[4].toFixed(4)),
  )
}
const p3 = [[], []]
for (let round = 0; round < 9; round++) {
  for (let j = 0; j < 2; j++) {
    const idx = (round + j) % 2
    const engine = engines[idx]
    const start = performance.now()
    for (let i = 0; i < 10000; i++) engine.oklch_chroma_max(((i % 99) + 1) / 100, i % 360, 'p3')
    p3[idx].push(performance.now() - start)
  }
}
console.log('10k P3', p3.map((r) => r.sort((a, b) => a - b)[4].toFixed(4)))

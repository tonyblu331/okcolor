import fs from 'node:fs'
const engines = []
for (const dir of process.argv.slice(2)) {
  const engine = await import(dir + '/okcolor_core.js')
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
        if (a !== b) {
          if (fail < 3) console.log(input, a, b)
          fail++
        }
        count++
      }
    }
console.log({ count, fail })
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
for (const e of engines) {
  let a = []
  for (let j = 0; j < 9; j++) {
    const start = performance.now()
    for (let i = 0; i < 10000; i++) e.oklch_chroma_max(((i % 99) + 1) / 100, i % 360, 'p3')
    a.push(performance.now() - start)
  }
  console.log('10k P3', a.sort((a, b) => a - b)[4])
}

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const engines = []
for (const dir of process.argv.slice(2)) {
  const engine = await import(pathToFileURL(resolve(dir, 'okcolor_core.js')).href)
  engine.initSync({ module: readFileSync(dir + '/okcolor_core_bg.wasm') })
  engines.push(engine)
}
if (!engines.length) throw Error('Pass one or more WASM build directories')
const repeat = (rule) => rule.repeat(Math.ceil(16384 / rule.length))
const ramp = (n) =>
  Array.from({ length: n }, (_, i) => '#' + ((i * 2654435761) & 0xffffff).toString(16).padStart(6, '0'))
const gradients = (colors) =>
  Array.from(
    { length: colors.length / 3 },
    (_, i) => '.a{background:linear-gradient(' + colors.slice(i * 3, i * 3 + 3).join(',') + ')}',
  ).join('')
for (const [name, css] of Object.entries({
  mixed: repeat('.btn{color:red;background:#3498db;border:1px solid rgb(255 0 0)}'),
  gradient: repeat('.a{background:linear-gradient(red,blue,#abcdef)}'),
  declarations: '.a{color:red;background:#3498db;border-color:rgb(255 0 0)}'.repeat(256),
  stops: '.a{background:linear-gradient(red,#3498db,rgb(255 0 0))}'.repeat(256),
  repeated: gradients(Array(256).fill(ramp(3)).flat()),
  distinct: gradients(ramp(768)),
})) {
  const count = JSON.parse(engines[0].audit_css(css)).legacy_count
  const output = engines[0].transform_css(css)
  console.log(name, css.length, output.length, count)
  for (const op of ['audit_css', 'transform_css']) {
    for (const engine of engines) assert.ok(engine[op](css) === engines[0][op](css), name + ' ' + op)
    const samples = engines.map(() => [])
    for (let round = 0; round < 11; round++)
      for (let j = 0; j < engines.length; j++) {
        const index = (j + round) % engines.length
        const fn = engines[index][op]
        const start = performance.now()
        for (let k = 0; k < 30; k++) fn(css)
        samples[index].push((performance.now() - start) / 30)
      }
    console.log(
      op,
      samples.map((s) => s.sort((a, b) => a - b)[5].toFixed(4)),
    )
  }
}

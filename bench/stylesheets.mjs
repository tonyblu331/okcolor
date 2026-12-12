// Run with the node_modules directory from the isolated fixture install in NEXT_STEPS.md.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const [before, after, root] = process.argv.slice(2)
if (!root) throw Error('Provide baseline build, candidate build, then fixture node_modules directory')
const engines = []
for (const dir of [before, after]) {
  const engine = await import(pathToFileURL(resolve(dir, 'okcolor_core.js')).href)
  const module = readFileSync(resolve(dir, 'okcolor_core_bg.wasm'))
  engine.initSync({ module })
  engines.push(engine)
}
const inputs = [
  ['bootstrap', 'dist/css/bootstrap.min.css'],
  ['bulma', 'css/bulma.min.css'],
  ['@picocss/pico', 'css/pico.min.css'],
  ['github-markdown-css', 'github-markdown.css'],
  ['normalize.css', 'normalize.css'],
]
const results = []
for (const [pkg, file] of inputs) {
  const css = readFileSync(resolve(root, pkg, file), 'utf8')
  const version = JSON.parse(readFileSync(resolve(root, pkg, 'package.json'), 'utf8')).version
  const bytes = Buffer.byteLength(css)
  const sha256 = createHash('sha256').update(css).digest('hex')
  for (const op of ['transform_css', 'audit_css']) {
    const [a, b] = engines.map((e) => e[op](css))
    assert.ok(a === b, pkg + ' ' + op + ' changed output')
    const samples = [[], []]
    const iterations = Math.max(1, Math.ceil(100000 / bytes))
    for (let r = -4; r < 16; r++) {
      for (let j = 0; j < 2; j++) {
        const idx = (r + j) & 1
        const fn = engines[idx][op]
        const start = performance.now()
        for (let k = 0; k < iterations; k++) fn(css)
        if (r >= 0) samples[idx].push((performance.now() - start) / iterations)
      }
    }
    const [oldMs, newMs] = samples.map((values) => {
      const ordered = [...values].sort((x, y) => x - y)
      return (ordered[7] + ordered[8]) / 2
    })
    const delta = 100 * (newMs / oldMs - 1)
    console.error(pkg, version, bytes, op, oldMs.toFixed(4), newMs.toFixed(4), delta.toFixed(1) + '%')
    results.push({ pkg, version, file, bytes, sha256, op, iterations, oldMs, newMs, delta, samples })
  }
}
console.log(JSON.stringify(results, null, 2))

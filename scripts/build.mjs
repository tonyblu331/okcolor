import { execFileSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const run = (script) => execFileSync(process.execPath, [script], { cwd: root, stdio: 'inherit' })
const wasm = resolve(root, 'packages/core-wasm/build/okcolor.wasm')

// CI builds the engine once and hands it to the jobs that cannot run Blood.
if (process.argv.includes('--skip-wasm')) console.log('Using the engine that is already built')
else run('scripts/build-wasm.mjs')
run('node_modules/tsdown/dist/run.mjs')
copyFileSync(wasm, resolve(root, 'dist/okcolor.wasm'))

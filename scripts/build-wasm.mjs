// Compiles the Blood engine in packages/core-wasm to packages/core-wasm/build/okcolor.wasm.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

const VERSION = '0.0.23'
const CLANG = 18
const MAX_BYTES = 100_000

const root = resolve(import.meta.dirname, '..')
const engine = resolve(root, 'packages/core-wasm')
const build = resolve(engine, 'build')
const wasm = resolve(build, 'okcolor.wasm')
const raw = resolve(build, 'raw.wasm')
const small = resolve(build, 'optimized.wasm')

const installed = resolve(homedir(), '.blood/bin/blood')
const blood = process.env.BLOOD ?? (existsSync(installed) ? installed : 'blood')

let version
try {
  version = execFileSync(blood, ['--version'], { encoding: 'utf8' }).split(' ')[1]
} catch {
  console.error(
    `The engine is written in Blood, and no Blood compiler was found. Install ${VERSION} from https://github.com/anomalyco/blood/releases or set BLOOD to its path.`,
  )
  process.exit(1)
}
// Blood changes between releases, so another version may reject or miscompile the engine.
if (version !== VERSION) console.warn(`Built with Blood ${version}. The engine is tested with ${VERSION}.`)

// Blood compiles through the machine's Clang, whose version changes the size and speed of the engine.
const env = { BLOOD_CC: `clang-${CLANG}`, BLOOD_WASM_LD: `wasm-ld-${CLANG}`, ...process.env }
for (const tool of [env.BLOOD_CC, env.BLOOD_WASM_LD]) {
  try {
    execFileSync(tool, ['--version'], { stdio: 'ignore' })
  } catch {
    console.error(`Building the engine needs ${tool}. Install Clang and LLD ${CLANG}, or set BLOOD_CC and BLOOD_WASM_LD.`)
    process.exit(1)
  }
}

mkdirSync(build, { recursive: true })
const target = ['--emit', 'cdylib', '--target', 'wasm32-unknown-unknown', '-o', raw]
execFileSync(blood, ['build', 'okcolor.wasm.root', ...target], { cwd: engine, env, stdio: 'inherit' })
const wasmOpt = resolve(root, 'node_modules/binaryen/bin/wasm-opt')
execFileSync(process.execPath, [wasmOpt, '-O3', '--all-features', raw, '-o', small], { stdio: 'inherit' })

const size = statSync(small).size
if (size >= MAX_BYTES) throw new Error(`The engine is ${size} bytes and must stay below ${MAX_BYTES}`)
// Last, so that a failed build never leaves a broken engine behind.
renameSync(small, wasm)
console.log(`okcolor.wasm: ${(size / 1000).toFixed(1)} kB`)

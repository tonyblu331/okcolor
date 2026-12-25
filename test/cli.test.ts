import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { auditCss, convertColor } from '../src/wasm.js'
import { parseArgs, resolveAuditMode } from '../src/cli.js'
import type { ColorSpace } from '../src/engine.js'
import { findCssFiles } from '../src/css-files.js'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, symlinkSync } from 'node:fs'

function canCreateSymlink(type: 'file' | 'junction'): boolean {
  const probe = resolve(tmpdir(), `okcolor-symlink-probe-${process.pid}-${type}`)
  const target = `${probe}-target`
  const link = `${probe}-link`
  try {
    if (type === 'junction') mkdirSync(target, { recursive: true })
    else writeFileSync(target, '')
    symlinkSync(target, link, type)
    return true
  } catch {
    return false
  } finally {
    if (existsSync(link)) rmSync(link, { recursive: true, force: true })
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
  }
}

const supportsDirectorySymlinks = canCreateSymlink('junction')
const supportsFileSymlinks = canCreateSymlink('file')

describe('CLI integration', () => {
  it('audit counts colors correctly', () => {
    const stats = auditCss('color: #ff0000; background: rgb(0, 255, 0); border: 1px solid red;')
    expect(stats.legacyCount).toBe(3)
    expect(stats.hexCount).toBe(1)
    expect(stats.rgbCount).toBe(1)
    expect(stats.namedCount).toBe(1)
  })

  it('audit gradient counts are isolated', () => {
    const stats = auditCss('background: linear-gradient(red, blue);')
    expect(stats.legacyCount).toBe(2)
    expect(stats.gradientCount).toBe(1)
    expect(stats.namedCount).toBe(2)
  })

  it('convertColor returns undefined for invalid input', () => {
    expect(convertColor('not-a-color', 'oklch')).toBeUndefined()
  })

  it('convertColor roundtrips hex to hsl', () => {
    expect(convertColor('#ff0000', 'hsl')).toBe('hsl(0 100% 50%)')
    expect(convertColor('#0000ff', 'hsl')).toBe('hsl(240 100% 50%)')
  })

  it('convertColor rejects unsupported spaces', () => {
    expect(() => convertColor('#ff0000', 'cmyk' as ColorSpace)).toThrow('Use: evenlch, evenlab, oklch')
  })

  it('audit named-only CSS works via bypass', () => {
    const stats = auditCss('color: red;')
    expect(stats.legacyCount).toBe(1)
    expect(stats.namedCount).toBe(1)
  })
})

describe('CLI token compiler argument parsing', () => {
  it('parses describe with target gamut', () => {
    expect(parseArgs(['node', 'okcolor', 'describe', '#ff5a00', '--gamut', 'p3'])).toMatchObject({
      command: 'describe',
      color: '#ff5a00',
      gamut: 'p3',
    })
  })

  it('parses expand token output flags', () => {
    expect(
      parseArgs([
        'node',
        'okcolor',
        'expand',
        'tokens.json',
        '--gamut',
        'p3',
        '--amount',
        '0.75',
        '--out',
        'colors.css',
      ]),
    ).toMatchObject({
      command: 'expand',
      path: 'tokens.json',
      gamut: 'p3',
      amount: 0.75,
      out: 'colors.css',
    })
  })

  it('parses fail-on gates for token audits', () => {
    expect(
      parseArgs([
        'node',
        'okcolor',
        'audit',
        'tokens.json',
        '--fail-on',
        'invalid-css,wcag2-regression',
        '--wcag2',
        'aaa',
        '--min-contrast=6',
      ]),
    ).toMatchObject({
      command: 'audit',
      failOn: ['invalid-css', 'wcag2-regression'],
      wcag2: 'aaa',
      minContrast: 6,
    })
  })

  it('parses explicit audit modes', () => {
    expect(parseArgs(['node', 'okcolor', 'audit', 'tokens.json', '--mode', 'tokens'])).toMatchObject({
      command: 'audit',
      path: 'tokens.json',
      auditMode: 'tokens',
    })
    expect(parseArgs(['node', 'okcolor', 'audit', 'src', '--mode=css'])).toMatchObject({
      command: 'audit',
      path: 'src',
      auditMode: 'css',
    })
  })

  it('classifies audit targets and rejects explicit mode mismatches', () => {
    expect(resolveAuditMode('tokens.json')).toBe('tokens')
    expect(resolveAuditMode('src')).toBe('css')
    expect(() => resolveAuditMode('tokens.json', 'css')).toThrow(/CSS audit mode expects/)
    expect(() => resolveAuditMode('src', 'tokens')).toThrow(/Token audit mode expects/)
  })

  it('treats a color with a slash as a color', () => {
    expect(parseArgs(['node', 'okcolor', 'convert', 'rgb(1 2 3 / 50%)'])).toMatchObject({ color: 'rgb(1 2 3 / 50%)' })
  })

  it.each([
    [['convert', 'red', '--to', 'cmyk'], 'Invalid value for --to: cmyk'],
    [['convert', 'red', '--to'], 'Missing value for --to'],
    [['convert', 'rgb(1', '2', '3)'], 'Quote colors'],
    [['convert', 'red', '--gamut', 'p3'], '--gamut is not supported by convert'],
    [['check', 'src', '--max-legacy-colors=12abc'], 'Invalid value for --max-legacy-colors'],
    [['audit'], 'Missing path argument'],
    [['paint'], 'Unknown command: paint'],
  ])('explains what is wrong with %j', (args, message) => {
    expect(() => parseArgs(['node', 'okcolor', ...args])).toThrow(message)
  })

  it('parses a grade recipe', () => {
    expect(parseArgs(['node', 'okcolor', 'grade', '#ff5a00', '--recipe', 'premium'])).toMatchObject({
      command: 'grade',
      color: '#ff5a00',
      recipe: 'premium',
    })
  })
})

describe('CLI parallel file processing', () => {
  const tmpDir = resolve(import.meta.dirname, '..', '.tmp-cli-test')

  beforeEach(() => {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true })
    mkdirSync(tmpDir, { recursive: true })
    for (let i = 0; i < 50; i++) {
      writeFileSync(resolve(tmpDir, `test-${i}.css`), `.a-${i} { color: #ff0000; background: rgb(0, 255, 0); }\n`)
    }
  })

  afterEach(() => {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true })
  })

  it('processes multiple files concurrently', async () => {
    const files = Array.from({ length: 50 }, (_, i) => resolve(tmpDir, `test-${i}.css`))
    const start = performance.now()

    const results = await Promise.all(
      files.map(async (file) => {
        const css = readFileSync(file, 'utf-8')
        return auditCss(css)
      }),
    )

    const elapsed = performance.now() - start
    const total = results.reduce((s, r) => s + r.legacyCount, 0)
    expect(total).toBe(100) // 2 colors x 50 files
    expect(elapsed).toBeLessThan(5000)
  })

  it('processes files without colors correctly', async () => {
    for (let i = 0; i < 10; i++) {
      writeFileSync(resolve(tmpDir, `empty-${i}.css`), '.x { display: flex; }\n')
    }

    const files = Array.from({ length: 10 }, (_, i) => resolve(tmpDir, `empty-${i}.css`))
    const results = await Promise.all(
      files.map(async (file) => {
        const css = readFileSync(file, 'utf-8')
        return auditCss(css)
      }),
    )

    const total = results.reduce((s, r) => s + r.legacyCount, 0)
    expect(total).toBe(0)
  })

  it.skipIf(!supportsDirectorySymlinks)('discovers CSS files inside symlinked directories', () => {
    const realDir = resolve(tmpDir, 'real-styles')
    const linkedDir = resolve(tmpDir, 'linked-styles')
    mkdirSync(realDir, { recursive: true })
    writeFileSync(resolve(realDir, 'linked.css'), '.x { color: #ff0000; }\n')

    symlinkSync(realDir, linkedDir, 'junction')

    const files = findCssFiles(tmpDir).map((file) => file.replaceAll('\\', '/'))
    expect(files.some((file) => file.endsWith('/linked-styles/linked.css'))).toBe(true)
  })

  it.skipIf(!supportsFileSymlinks)('discovers symlinked CSS files', () => {
    const realFile = resolve(tmpDir, 'real-file.css')
    const linkedFile = resolve(tmpDir, 'linked-file.css')
    writeFileSync(realFile, '.x { color: #ff0000; }\n')

    symlinkSync(realFile, linkedFile, 'file')

    const files = findCssFiles(tmpDir).map((file) => file.replaceAll('\\', '/'))
    expect(files.some((file) => file.endsWith('/linked-file.css'))).toBe(true)
  })

  it.skipIf(!supportsDirectorySymlinks)('skips recursive symlinked directories', () => {
    writeFileSync(resolve(tmpDir, 'root.css'), '.x { color: #ff0000; }\n')
    symlinkSync(tmpDir, resolve(tmpDir, 'loop'), 'junction')

    const files = findCssFiles(tmpDir).map((file) => file.replaceAll('\\', '/'))
    expect(files.filter((file) => file.endsWith('/root.css'))).toHaveLength(1)
  })

  it.skipIf(!supportsFileSymlinks)('skips dangling symlinked CSS files', () => {
    const linkedFile = resolve(tmpDir, 'dangling.css')
    symlinkSync(resolve(tmpDir, 'missing.css'), linkedFile, 'file')

    expect(() => findCssFiles(tmpDir)).not.toThrow()
  })

  it('auditCss handles empty CSS gracefully', async () => {
    const stats = auditCss('')
    expect(stats.legacyCount).toBe(0)
    expect(stats.hexCount).toBe(0)
  })

  it('files that do not exist throw ENOENT at filesystem level', () => {
    const bogusPath = resolve(tmpDir, 'does-not-exist.css')
    expect(() => readFileSync(bogusPath, 'utf-8')).toThrow('ENOENT')
  })
})

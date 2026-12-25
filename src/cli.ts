#!/usr/bin/env node
import { existsSync, realpathSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError, describeCli, EXIT_CODES, formatHelp, isJsonPath, parseArgs, type AuditMode, type CliArgs } from './cli-args.js'
import { findCssFiles, processFiles } from './css-files.js'
import type { CssAudit } from './engine.js'
import { findColorIssues } from './scope.js'
import { collectBlockingFailures, compileTokens } from './token/compiler.js'
import { describeColor, expandChroma, fitGamut, formatDescription, gradeColor } from './token/transforms.js'
import type { CompileResult, OkColorCompileOptions, Strategy, TargetOptions } from './token/types.js'
import { auditCss, convertColor } from './wasm.js'

export { parseArgs } from './cli-args.js'

const COUNT_LABELS: Array<[keyof CssAudit, string]> = [
  ['legacyCount', 'Total legacy colors'],
  ['hexCount', 'Hex'],
  ['rgbCount', 'RGB / RGBA'],
  ['hslCount', 'HSL / HSLA'],
  ['hwbCount', 'HWB'],
  ['namedCount', 'Named'],
  ['evenlabCount', 'Evenlab / Evenlch'],
  ['gradientCount', 'Gradients upgraded'],
]

export function resolveAuditMode(path: string, requested?: AuditMode): AuditMode {
  const inferred: AuditMode = isJsonPath(path) ? 'tokens' : 'css'
  if (!requested || requested === inferred) return inferred
  throw new CliError(
    'input',
    requested === 'tokens'
      ? `Token audit mode expects a .json token file: ${path}`
      : `CSS audit mode expects CSS, not token JSON: ${path}`,
    { command: 'audit' },
  )
}

/** Prints data for programs or text for people. */
function print(args: CliArgs, data: unknown, text: () => string): void {
  console.log(args.format === 'json' ? JSON.stringify(data, null, 2) : text())
}

function cssFiles(args: CliArgs): string[] {
  const path = resolve(args.path!)
  if (!existsSync(path)) throw new CliError('input', `Path not found: ${path}`, { command: args.command })
  return statSync(path).isFile() ? [path] : findCssFiles(path)
}

async function auditFiles(files: string[]): Promise<Array<{ file: string; stats: CssAudit }>> {
  const entries = await processFiles(files, (css) => auditCss(css))
  return entries.map(({ file, result }) => ({ file, stats: result }))
}

async function runAudit(args: CliArgs): Promise<number> {
  if (resolveAuditMode(args.path!, args.auditMode) === 'tokens') return runTokenAudit(args)

  const scanned = cssFiles(args)
  const files = await auditFiles(scanned)
  const totals = Object.fromEntries(
    COUNT_LABELS.map(([key]) => [key, files.reduce((sum, { stats }) => sum + stats[key], 0)]),
  ) as unknown as CssAudit
  const report = { mode: 'css-debt', totals, files }
  if (args.report) await writeTextFile(args.report, JSON.stringify(report, null, 2))

  print(args, report, () => {
    const offenders = files
      .filter(({ stats }) => stats.legacyCount > 0)
      .sort((a, b) => b.stats.legacyCount - a.stats.legacyCount)
      .slice(0, 10)
    return [
      '\n  📊  okcolor CSS audit\n',
      `  Scanned ${scanned.length} file(s)`,
      '  ──────────────────────────────',
      ...COUNT_LABELS.map(([key, label]) => `  ${label.padEnd(20)}: ${totals[key]}`),
      ...(offenders.length ? ['\n  Top offenders:'] : []),
      ...offenders.map(({ file, stats }) => `    ${file}  →  ${stats.legacyCount} legacy`),
      '',
    ].join('\n')
  })
  return EXIT_CODES.ok
}

async function runTokenAudit(args: CliArgs): Promise<number> {
  const result = await compileTokens(resolve(args.path!), { audit: auditOptions(args) })
  const report = { mode: 'token-contrast', ...result.report }
  if (args.report) await writeTextFile(args.report, JSON.stringify(report, null, 2))
  const code = gate(result, args)
  if (args.format === 'json' || code === EXIT_CODES.ok) {
    print(args, report, () => `✓ Token audit passed (${result.report.tokens.length} token(s))`)
  }
  return code
}

async function runCheck(args: CliArgs): Promise<number> {
  const offenders = (await auditFiles(cssFiles(args)))
    .map(({ file, stats }) => ({ file, count: stats.legacyCount - (args.allowNamed ? stats.namedCount : 0) }))
    .filter(({ count }) => count > 0)
  const totalLegacy = offenders.reduce((sum, { count }) => sum + count, 0)
  const max = args.maxLegacyColors ?? null
  const passed = max === null || totalLegacy <= max

  print(args, { passed, totalLegacy, max, offenders }, () =>
    passed
      ? `✓ Color check passed (${totalLegacy} legacy colors)`
      : [
          `✗ Color check failed: ${totalLegacy} legacy colors found (max: ${max})`,
          ...offenders.map(({ file, count }) => `  ${file}: ${count}`),
        ].join('\n'),
  )
  return passed ? EXIT_CODES.ok : EXIT_CODES.checkFailed
}

async function runScope(args: CliArgs): Promise<number> {
  const files = cssFiles(args)
  const issues = await findColorIssues(files)
  const errors = issues.filter(({ severity }) => severity === 'error').length

  print(args, { filesScanned: files.length, issues }, () =>
    [
      '\n  🔬  okcolor scope\n',
      `  Scanned ${files.length} file(s)`,
      issues.length === 0
        ? '  ✓ No issues found'
        : `  ${errors} error(s), ${issues.length - errors} warning(s)\n`,
      ...issues.map(
        ({ file, line, message, severity }) => `  ${severity === 'error' ? '✗' : '⚠'} ${file}:${line}\n     ${message}`,
      ),
      '',
    ].join('\n'),
  )
  return errors > 0 ? EXIT_CODES.checkFailed : EXIT_CODES.ok
}

async function runConvert(args: CliArgs): Promise<number> {
  if (args.path) {
    const format = args.toSpace ?? 'hex'
    if (format !== 'hex' && format !== 'oklch') {
      throw new CliError('usage', `Token files convert to hex or oklch, not ${format}`, {
        command: 'convert',
        allowed: ['hex', 'oklch'],
      })
    }
    const result = await compileTokens(resolve(args.path), {
      targets: { base: { gamut: 'srgb', strategy: 'convert', format } },
    })
    await emitTokens(args, result)
    return EXIT_CODES.ok
  }

  const space = args.toSpace ?? 'evenlch'
  const css = convertColor(args.color!, space)
  if (!css) throw new CliError('input', `Cannot convert: ${args.color}`, { command: 'convert' })
  if (args.out) await writeTextFile(args.out, `${css}\n`)
  else print(args, { input: args.color, space, css }, () => css)
  return EXIT_CODES.ok
}

async function runTransform(args: CliArgs, strategy: Exclude<Strategy, 'convert'>): Promise<number> {
  const gamut = args.gamut ?? (strategy === 'fit' ? 'srgb' : 'p3')
  const { amount, recipe } = args

  if (args.path) {
    const target: TargetOptions = { gamut, strategy, amount, recipe, format: 'oklch' }
    const result = await compileTokens(resolve(args.path), {
      targets:
        gamut === 'srgb'
          ? { base: target }
          : { base: { gamut: 'srgb', strategy: 'convert', format: 'hex' }, p3: target },
      audit: auditOptions(args),
    })
    await emitTokens(args, result)
    return gate(result, args)
  }

  const color = args.color!
  const result =
    strategy === 'expand'
      ? expandChroma(color, { gamut, amount })
      : strategy === 'fit'
        ? fitGamut(color, { gamut })
        : gradeColor(color, { gamut, amount, recipe: recipe ?? 'premium' })
  if (args.report) await writeTextFile(args.report, JSON.stringify(result, null, 2))
  if (args.out) await writeTextFile(args.out, `${result.css}\n`)
  else print(args, result, () => result.css)
  return EXIT_CODES.ok
}

function runDescribe(args: CliArgs): number {
  const options = { gamut: args.gamut, amount: args.amount }
  const color = args.color!
  print(args, args.format === 'json' && describeColor(color, options), () => formatDescription(color, options))
  return EXIT_CODES.ok
}

/** Writes what compiled tokens produced to the files asked for, and the CSS to stdout otherwise. */
async function emitTokens(args: CliArgs, { css, report }: CompileResult): Promise<void> {
  if (args.report) await writeTextFile(args.report, JSON.stringify(report, null, 2))
  if (args.out) await writeTextFile(args.out, css)
  else print(args, { css, report }, () => css)
}

/** The exit code for the failures that `--fail-on` selects. Names them on stderr. */
function gate(result: CompileResult, args: CliArgs): number {
  const failures = collectBlockingFailures(result, args.failOn)
  if (failures.length === 0) return EXIT_CODES.ok
  console.error(
    args.format === 'json'
      ? JSON.stringify({ error: { code: 'check-failed', message: `${failures.length} blocking failure(s)`, failures } })
      : [`okcolor audit failed (${failures.length}):`, ...failures.map(({ message }) => `  ${message}`)].join('\n'),
  )
  return EXIT_CODES.checkFailed
}

function auditOptions({ failOn, wcag2, minContrast }: CliArgs): OkColorCompileOptions['audit'] {
  return { failOn, wcag2: wcag2 || minContrast ? { level: wcag2, requiredRatio: minContrast } : undefined }
}

async function writeTextFile(path: string, content: string): Promise<void> {
  const full = resolve(path)
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content)
}

async function run(args: CliArgs): Promise<number> {
  switch (args.command) {
    case 'help':
      print(args, describeCli(), formatHelp)
      return EXIT_CODES.ok
    case 'audit':
      return runAudit(args)
    case 'check':
      return runCheck(args)
    case 'scope':
      return runScope(args)
    case 'convert':
      return runConvert(args)
    case 'describe':
      return runDescribe(args)
    case 'expand':
    case 'grade':
    case 'fit':
      return runTransform(args, args.command)
  }
}

/** Reports why a command could not run, as JSON when the call asked for JSON. */
function reportError(error: unknown, argv: string[]): void {
  const message = error instanceof Error ? error.message : String(error)
  const known = error instanceof CliError ? error : undefined
  if (/--format[= ]json\b/i.test(argv.join(' '))) {
    console.error(JSON.stringify({ error: { code: known?.code ?? 'input', message, ...known?.details } }))
    return
  }
  console.error(message)
  if (known?.code === 'usage') console.error(formatHelp(known.details.command))
}

function isCliEntryPoint(): boolean {
  if (!process.argv[1]) return false
  const modulePath = fileURLToPath(import.meta.url)
  try {
    return realpathSync.native(resolve(process.argv[1])) === realpathSync.native(modulePath)
  } catch {
    return resolve(process.argv[1]) === modulePath
  }
}

if (isCliEntryPoint()) {
  try {
    process.exitCode = await run(parseArgs(process.argv))
  } catch (error) {
    reportError(error, process.argv)
    process.exitCode = EXIT_CODES.error
  }
}

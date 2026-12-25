import { COLOR_SPACES, GAMUTS, type ColorSpace, type Gamut } from './engine.js'
import {
  AUDIT_FAILURE_KINDS,
  RECIPE_NAMES,
  WCAG2_LEVELS,
  type AuditFailureKind,
  type RecipeName,
  type Wcag2Level,
} from './token/types.js'

export const AUDIT_MODES = ['css', 'tokens'] as const
export type AuditMode = (typeof AUDIT_MODES)[number]

export interface CliOptions {
  format: 'pretty' | 'json'
  auditMode?: AuditMode
  maxLegacyColors?: number
  allowNamed?: boolean
  toSpace?: ColorSpace
  gamut?: Gamut
  amount?: number
  recipe?: RecipeName
  out?: string
  report?: string
  failOn?: AuditFailureKind[]
  wcag2?: Wcag2Level
  minContrast?: number
}

export interface CliArgs extends CliOptions {
  command: CommandName
  /** A folder, a stylesheet or a token file. */
  path?: string
  /** A CSS color, for the commands that take one. */
  color?: string
}

interface Option {
  key: keyof CliOptions
  type: 'text' | 'number' | 'integer' | 'choice' | 'choices' | 'switch'
  values?: readonly string[]
  /** The smallest number allowed. */
  min?: number
  /** Whether `min` itself is out. */
  aboveMin?: boolean
  description: string
}

/** Every option once. `COMMANDS` says which command takes which. */
const OPTIONS = {
  format: { key: 'format', type: 'choice', values: ['pretty', 'json'], description: 'Output for people or for programs' },
  mode: { key: 'auditMode', type: 'choice', values: AUDIT_MODES, description: 'What to audit. Follows the path when left out' },
  'max-legacy-colors': { key: 'maxLegacyColors', type: 'integer', min: 0, description: 'Fail above this many. Never fails when left out' },
  'allow-named': { key: 'allowNamed', type: 'switch', description: 'Leave named colors out of the count' },
  to: { key: 'toSpace', type: 'choice', values: COLOR_SPACES, description: 'Space to write. evenlch for colors, hex for token files' },
  gamut: { key: 'gamut', type: 'choice', values: GAMUTS, description: 'Target gamut' },
  amount: { key: 'amount', type: 'number', description: 'Share of the chroma that is left to use, from 0 to 1' },
  recipe: { key: 'recipe', type: 'choice', values: RECIPE_NAMES, description: 'Look to apply. premium when left out' },
  out: { key: 'out', type: 'text', description: 'Write the CSS to this file' },
  report: { key: 'report', type: 'text', description: 'Write the JSON report to this file' },
  'fail-on': { key: 'failOn', type: 'choices', values: AUDIT_FAILURE_KINDS, description: 'Failures that end with exit code 1, separated by commas. All when left out' },
  wcag2: { key: 'wcag2', type: 'choice', values: WCAG2_LEVELS, description: 'WCAG 2 level that every pair must reach' },
  'min-contrast': { key: 'minContrast', type: 'number', min: 0, aboveMin: true, description: 'Contrast ratio that every pair must reach' },
} as const satisfies Record<string, Option>

type OptionName = keyof typeof OPTIONS

interface Command {
  summary: string
  input: 'path' | 'color' | 'color|tokens.json' | 'none'
  options: readonly OptionName[]
}

const TOKEN_GATES = ['out', 'report', 'fail-on', 'wcag2', 'min-contrast'] as const

export const COMMANDS = {
  audit: {
    summary: 'Count the legacy colors in CSS, or check the gamut and contrast of tokens',
    input: 'path',
    options: ['mode', 'report', 'fail-on', 'wcag2', 'min-contrast', 'format'],
  },
  check: {
    summary: 'Fail when CSS has too many legacy colors',
    input: 'path',
    options: ['max-legacy-colors', 'allow-named', 'format'],
  },
  scope: { summary: 'Find colors that are probably mistakes', input: 'path', options: ['format'] },
  convert: {
    summary: 'Convert a color. Browsers cannot read evenlch() or evenlab(): use them in CSS that okcolor builds',
    input: 'color|tokens.json',
    options: ['to', 'out', 'format'],
  },
  expand: {
    summary: 'Raise chroma toward the edge of a wide gamut',
    input: 'color|tokens.json',
    options: ['gamut', 'amount', ...TOKEN_GATES, 'format'],
  },
  grade: {
    summary: 'Apply an art-directed recipe',
    input: 'color|tokens.json',
    options: ['recipe', 'gamut', 'amount', ...TOKEN_GATES, 'format'],
  },
  fit: {
    summary: 'Lower chroma until a color fits a gamut',
    input: 'color|tokens.json',
    options: ['gamut', ...TOKEN_GATES, 'format'],
  },
  describe: {
    summary: 'Show the OKLCH values of a color and the chroma it has left',
    input: 'color',
    options: ['gamut', 'amount', 'format'],
  },
  help: { summary: 'Show the commands. With --format json, as data', input: 'none', options: ['format'] },
} as const satisfies Record<string, Command>

export type CommandName = keyof typeof COMMANDS
const COMMAND_NAMES = Object.keys(COMMANDS) as CommandName[]

export const EXIT_CODES = { ok: 0, checkFailed: 1, error: 2 } as const

const EXAMPLES = [
  'okcolor audit ./src',
  'okcolor check . --max-legacy-colors 10',
  'okcolor convert "#ff0000" --to hsl',
  'okcolor expand ./tokens.json --gamut p3 --amount 0.75 --out colors.css',
]

/** Why a command could not run. `allowed` lists the values that would have worked. */
export class CliError extends Error {
  constructor(
    readonly code: 'usage' | 'input',
    message: string,
    readonly details: { command?: CommandName; allowed?: readonly string[] } = {},
  ) {
    super(message)
    this.name = 'CliError'
  }
}

export function isJsonPath(path: string | undefined): path is string {
  return !!path && /\.json$/i.test(path)
}

export function parseArgs(argv: string[]): CliArgs {
  const [name, ...args] = argv.slice(2)
  if (name === undefined || name === '--help' || name === '-h') return { ...parseOptions('help', args), command: 'help' }
  if (!isOneOf(name, COMMAND_NAMES)) {
    throw new CliError('usage', `Unknown command: ${name}`, { allowed: COMMAND_NAMES })
  }
  if (args.includes('--help') || args.includes('-h')) return { command: 'help', format: 'pretty' }
  return parseOptions(name, args)
}

function parseOptions(command: CommandName, args: string[]): CliArgs {
  const usage = (message: string, allowed?: readonly string[]) => new CliError('usage', message, { command, allowed })
  const spec: Command = COMMANDS[command]
  const values: Partial<Record<keyof CliOptions, unknown>> = {}
  const inputs: string[] = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--') {
      inputs.push(...args.slice(i + 1))
      break
    }
    if (!arg.startsWith('-')) {
      inputs.push(arg)
      continue
    }
    const [, name = '', inline] = /^--([^=]*)(?:=(.*))?$/s.exec(arg) ?? []
    if (!isOneOf(name, spec.options)) {
      const known = name in OPTIONS ? `--${name} is not supported by ${command}` : `Unknown option: ${arg}`
      throw usage(known, spec.options.map((option) => `--${option}`))
    }
    const option: Option = OPTIONS[name]
    if (option.type === 'switch') {
      if (inline !== undefined) throw usage(`--${name} takes no value`)
      values[option.key] = true
      continue
    }
    const text = inline ?? args[++i]
    if (text === undefined || text === '') throw usage(`Missing value for --${name}`, option.values)
    values[option.key] = parseValue(name, option, text, usage)
  }

  if (inputs.length > 1) throw usage(`Expected one ${spec.input}, got ${inputs.length}. Quote colors that contain spaces`)
  const input = inputs[0]
  if (input === undefined && spec.input !== 'none') {
    throw usage(`Missing ${spec.input === 'color|tokens.json' ? 'color or token file' : spec.input} argument`)
  }
  const isPath = spec.input === 'path' || (spec.input !== 'color' && isJsonPath(input))
  return {
    format: 'pretty',
    ...(values as Partial<CliOptions>),
    command,
    ...(input === undefined ? {} : isPath ? { path: input } : { color: input }),
  }
}

function parseValue(
  name: string,
  option: Option,
  text: string,
  usage: (message: string, allowed?: readonly string[]) => CliError,
): unknown {
  const { type, values = [], min = -Infinity, aboveMin } = option
  if (type === 'text') return text
  if (type === 'number' || type === 'integer') {
    const n = Number(text)
    if (!Number.isFinite(n) || n < min || (aboveMin && n === min) || (type === 'integer' && !Number.isInteger(n))) {
      throw usage(`Invalid value for --${name}: ${text}`)
    }
    return n
  }
  const parts = (type === 'choices' ? text.split(',').filter((part) => part.trim()) : [text]).map((part) =>
    part.trim().toLowerCase(),
  )
  for (const part of parts) {
    if (!values.includes(part)) throw usage(`Invalid value for --${name}: ${part}. Use: ${values.join(', ')}`, values)
  }
  return type === 'choices' ? parts : parts[0]
}

function isOneOf<T extends string>(value: string, values: readonly T[]): value is T {
  return (values as readonly string[]).includes(value)
}

function usageLine(name: CommandName): string {
  const { input, options }: Command = COMMANDS[name]
  const flags = options.map((option) => {
    const { type, values }: Option = OPTIONS[option]
    if (type === 'switch') return `[--${option}]`
    const value = type === 'text' ? 'file' : values ? (values.length < 3 ? values.join('|') : option) : 'number'
    return `[--${option} <${value}>]`
  })
  return ['okcolor', name, ...(input === 'none' ? [] : [`<${input}>`]), ...flags].join(' ')
}

/** The usage of one command, or of all of them. */
export function formatHelp(command?: CommandName): string {
  if (command) return `Usage: ${usageLine(command)}`
  const commands = COMMAND_NAMES.map((name) => `  ${usageLine(name)}\n      ${COMMANDS[name].summary}.`)
  const options = Object.entries(OPTIONS).map(([name, option]) => {
    const { description, values }: Option = option
    return `  --${name.padEnd(18)} ${description}.${values ? ` One of: ${values.join(', ')}.` : ''}`
  })
  return [
    'okcolor: build-time color modernizer',
    `Usage:\n${commands.join('\n\n')}`,
    `Options:\n${options.join('\n')}`,
    'Exit codes: 0 done, 1 a check failed, 2 the command could not run.\nResults go to stdout and errors to stderr. With --format json both are JSON.',
    `Examples:\n${EXAMPLES.map((example) => `  npx ${example}`).join('\n')}`,
  ].join('\n\n')
}

/** The same help as data, for programs that build a call. */
export function describeCli() {
  return {
    commands: COMMAND_NAMES.map((name) => {
      const { summary, input, options }: Command = COMMANDS[name]
      return { name, summary, input, options }
    }),
    options: Object.entries(OPTIONS).map(([name, option]) => {
      const { type, values, description }: Option = option
      return { name, type, ...(values && { values }), description }
    }),
    exitCodes: EXIT_CODES,
    examples: EXAMPLES,
  }
}

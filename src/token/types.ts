import type { ColorMathPort, Gamut, Oklch } from '../engine.js'
export type { ColorMathPort, Gamut, Oklch } from '../engine.js'

export const AUDIT_FAILURE_KINDS = ['invalid-css', 'out-of-gamut', 'wcag2-regression'] as const
export type AuditFailureKind = (typeof AUDIT_FAILURE_KINDS)[number]
export const WCAG2_LEVELS = ['aa', 'aaa'] as const
export type Wcag2Level = (typeof WCAG2_LEVELS)[number]
export type Strategy = 'convert' | 'expand' | 'grade' | 'fit'
export type TokenFormat = 'hex' | 'oklch'
export const RECIPE_NAMES = ['literal', 'vivid', 'deeper', 'premium', 'muted', 'softer', 'warmer', 'cooler'] as const
export type RecipeName = (typeof RECIPE_NAMES)[number]

export function isRecipeName(value: unknown): value is RecipeName {
  return typeof value === 'string' && (RECIPE_NAMES as readonly string[]).includes(value)
}

export interface TransformDelta {
  lightness: number
  chroma: number
  hue: number
}

export type TransformSkippedReason = 'chroma-below-threshold'

export interface ParsedColor {
  input: string
  hex: string
  oklch: Oklch
  alpha: number
  sourceGamut: 'srgb'
}

export interface TargetOptions {
  gamut?: Gamut
  strategy?: Strategy
  /** How far to go toward the most chroma the gamut allows, from 0 to 1. */
  amount?: number
  format?: TokenFormat
  /** Used by the `grade` strategy. */
  recipe?: RecipeName
  math?: ColorMathPort
}

/** What a named recipe changes in the target of the tokens that ask for it. */
export interface RecipeOptions extends TargetOptions {
  /** Another name for `recipe`. */
  intent?: RecipeName
  lightness?: number
}

export interface GradeOptions extends TargetOptions {
  recipe: RecipeName
}

export interface TransformResult {
  source: ParsedColor
  oklch: Oklch
  alpha: number
  css: string
  cMax: number
  amount: number
  gamut: Gamut
  strategy: Strategy
  recipe?: RecipeName
  delta: TransformDelta
  inGamut: boolean
  syntaxValid: boolean
  displaySafe: boolean
  neutralSkipped?: boolean
  skippedReason?: TransformSkippedReason
}

export interface ColorDescription {
  source: ParsedColor
  target: {
    gamut: Gamut
    cMax: number
    /** Chroma left before the gamut ends. */
    availableChromaBudget: number
  }
  /** CSS for a few ways to use the color. */
  suggestions: { literal: string; expanded: string; premium: string }
}

export interface OkColorCompileOptions {
  targets?: Record<string, TargetOptions>
  recipes?: Record<string, RecipeOptions>
  audit?: {
    failOn?: AuditFailureKind[]
    wcag2?: {
      /** Default is the token's declared requirement, falling back to AA. */
      level?: Wcag2Level
      /** Overrides level and token requirement when set. */
      requiredRatio?: number
    }
  }
}

export interface WcagContrastResult {
  foreground: string
  background: string
  target: Gamut
  ratio: number
  required: number
  requirement: `wcag2-${Wcag2Level}` | 'custom'
  status: 'pass' | 'fail'
}

export interface ApcaContrastResult {
  foreground: string
  background: string
  target: Gamut
  lc: number
  polarity: 'normal' | 'reverse' | 'none'
  advisory: 'pass-body' | 'pass-large' | 'fail'
}

export type ContrastPairStatus = 'evaluated' | 'skipped'
export type ContrastPairSkippedReason = 'missing-background' | 'missing-foreground' | 'missing-target' | 'alpha-unsupported'

export interface ContrastPairReport {
  foreground: string
  background: string
  target: Gamut
  status: ContrastPairStatus
  wcag2Key?: string
  apcaKey?: string
  skippedReason?: ContrastPairSkippedReason
  message?: string
}

export interface CompiledTokenReport {
  token: string
  source: string
  sourceGamut: 'srgb'
  oklch: Oklch
  targets: Record<
    string,
    {
      gamut: Gamut
      strategy: Strategy
      recipe?: RecipeName
      delta: TransformDelta
      inGamut: boolean
      syntaxValid: boolean
      displaySafe: boolean
      css: string
      cMax?: number
      amount?: number
      neutralSkipped?: boolean
      skippedReason?: TransformSkippedReason
    }
  >
  contrast: {
    wcag2: Record<string, WcagContrastResult>
    apca: Record<string, ApcaContrastResult>
  }
}


export type TokenParseDiagnosticKind =
  | 'unsupported-token-shape'
  | 'unsupported-color-space'
  | 'invalid-color-components'

export interface TokenParseDiagnostic {
  token: string
  kind: TokenParseDiagnosticKind
  severity: 'warning'
  path: string
  message: string
}

export interface CompileAuditFailure {
  kind: AuditFailureKind
  token: string
  target?: string
  message: string
}

export const COMPILE_REPORT_SCHEMA_VERSION = 1 as const
export type CompileReportSchemaVersion = typeof COMPILE_REPORT_SCHEMA_VERSION

export interface CompileReport {
  schemaVersion: CompileReportSchemaVersion
  tokens: CompiledTokenReport[]
  diagnostics: TokenParseDiagnostic[]
  contrastPairs: ContrastPairReport[]
  summary: {
    contrastPassed: boolean
    failureCount: number
    failures: CompileAuditFailure[]
  }
}

export interface CompileResult {
  css: string
  report: CompileReport
  designTokens: Record<string, unknown>
}

export const DEFAULT_AMOUNT = 0.75
export const NEUTRAL_CHROMA_THRESHOLD = 0.02

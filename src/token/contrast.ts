import { oklchRelativeLuminance, srgbRelativeLuminance } from '../wasm.js'
import { isRecord, round } from './color.js'
import type { ApcaContrastResult, Gamut, Oklch, Wcag2Level, WcagContrastResult } from './types.js'

export interface CompiledColorTargets {
  srgb: CompiledContrastColor
  p3?: CompiledContrastColor
}

type CompiledContrastColor = { hex: string; alpha: number } | { oklch: Oklch; alpha: number }

export interface DeclaredContrastPair {
  background: string
  foreground: string
  requirement: Wcag2Requirement
}

export type Wcag2Requirement = `wcag2-${Wcag2Level}`

export interface Wcag2AuditPolicy {
  level?: Wcag2Level
  requiredRatio?: number
}

export function extractDeclaredContrastPairs(tokens: Record<string, unknown>): DeclaredContrastPair[] {
  const pairs: DeclaredContrastPair[] = []
  for (const [background, token] of Object.entries(tokens)) {
    if (!isRecord(token) || !isRecord(token.okcolor) || typeof token.okcolor.text !== 'string') continue
    pairs.push({
      background,
      foreground: token.okcolor.text,
      requirement: normalizeRequirement(token.okcolor.contrast),
    })
  }
  return pairs
}

export function auditContrastPair(
  pair: DeclaredContrastPair,
  colors: Record<string, CompiledColorTargets>,
  target: Gamut,
  policy: Wcag2AuditPolicy = {},
): { key: string; wcag2: WcagContrastResult; apca: ApcaContrastResult } | undefined {
  const foreground = colors[pair.foreground]?.[target]
  const background = colors[pair.background]?.[target]
  if (!foreground || !background) return undefined

  const foregroundY = relativeLuminance(foreground)
  const backgroundY = relativeLuminance(background)
  const ratio = wcagContrastRatio(foregroundY, backgroundY)
  const { requirement, required } = resolveRequirement(pair.requirement, policy)
  const key = `${pair.foreground}@${target}`
  return {
    key,
    wcag2: {
      foreground: pair.foreground,
      background: pair.background,
      target,
      ratio,
      required,
      requirement,
      status: ratio >= required ? 'pass' : 'fail',
    },
    apca: apcaContrast(foregroundY, backgroundY, pair.foreground, pair.background, target),
  }
}

export function apcaContrast(
  foregroundY: number,
  backgroundY: number,
  foreground: string,
  background: string,
  target: Gamut,
): ApcaContrastResult {
  const lc = round(apcaLc(foregroundY, backgroundY), 1)
  const absLc = Math.abs(lc)
  return {
    foreground,
    background,
    target,
    lc,
    polarity: lc > 0 ? 'normal' : lc < 0 ? 'reverse' : 'none',
    advisory: absLc >= 60 ? 'pass-body' : absLc >= 45 ? 'pass-large' : 'fail',
  }
}

function apcaLc(foregroundY: number, backgroundY: number): number {
  const normalBgExponent = 0.56
  const normalTextExponent = 0.57
  const reverseTextExponent = 0.62
  const reverseBgExponent = 0.65
  const scale = 1.14
  const lowContrastOffset = 0.027
  const lowContrastClip = 0.1
  const deltaYMin = 0.0005

  const foreground = softClampBlack(foregroundY)
  const background = softClampBlack(backgroundY)
  if (Math.abs(background - foreground) < deltaYMin) return 0

  if (background > foreground) {
    const sapc = (background ** normalBgExponent - foreground ** normalTextExponent) * scale
    return sapc < lowContrastClip ? 0 : (sapc - lowContrastOffset) * 100
  }

  const sapc = (background ** reverseBgExponent - foreground ** reverseTextExponent) * scale
  return sapc > -lowContrastClip ? 0 : (sapc + lowContrastOffset) * 100
}

function softClampBlack(y: number): number {
  const threshold = 0.022
  if (y >= threshold) return y
  return y + (threshold - y) ** 1.414
}

export function wcagContrastRatio(a: number, b: number): number {
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

function relativeLuminance(color: CompiledContrastColor): number {
  if ('hex' in color) return srgbRelativeLuminance(Number.parseInt(color.hex.slice(1, 7), 16))
  const { l, c, h } = color.oklch
  return oklchRelativeLuminance(l, c, h)
}

function normalizeRequirement(value: unknown): Wcag2Requirement {
  if (value === 'wcag2-aaa') return 'wcag2-aaa'
  return 'wcag2-aa'
}

function resolveRequirement(
  declared: Wcag2Requirement,
  policy: Wcag2AuditPolicy,
): Pick<WcagContrastResult, 'requirement' | 'required'> {
  const { requiredRatio, level } = policy
  if (typeof requiredRatio === 'number' && Number.isFinite(requiredRatio) && requiredRatio > 0) {
    return { requirement: 'custom', required: requiredRatio }
  }
  const requirement = level ? normalizeRequirement(`wcag2-${level}`) : declared
  return { requirement, required: requirement === 'wcag2-aaa' ? 7 : 4.5 }
}

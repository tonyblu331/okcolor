import { describe, expect, it, vi } from 'vitest'
import { okColor } from '../src/vite.js'
import { auditCss, convertColor, transformCss } from '../src/wasm.js'

// [L, a, b] and [L, C, h] from evenlab.js 0.1 (https://meetevenlab.vercel.app).
const REFERENCE: Array<[string, number[], number[]]> = [
    ['#ff0000', [0.532371,0.335745,0.250534], [0.532371,0.418917,32.287112]],
    ['#00ff00', [0.877355,-0.322393,0.293281], [0.877355,0.435833,137.539413]],
    ['#0000ff', [0.323009,0.055355,-0.48771], [0.323009,0.490841,259.713057]],
    ['#d92b4b', [0.482475,0.330909,0.141389], [0.482475,0.35985,19.775788]],
    ['#0a0a14', [0.03,0.010449,-0.042389], [0.03,0.043658,270.657512]],
    ['#808080', [0.53585,0,0], [0.53585,0,0]],
    ['#ffffff', [1,0,0], [1,0,0]],
    ['#000000', [0,0,0], [0,0,0]],
]

const numbers = (css: string | undefined) => (css?.match(/-?[\d.]+/g) ?? []).map(Number)
const gradient = (value: string) => transformCss(`background: ${value};`).slice('background: '.length, -1)

describe('evenlab and evenlch', () => {
  it.each(REFERENCE)('matches evenlab.js for %s', (hex, lab, lch) => {
    numbers(convertColor(hex, 'evenlab')).forEach((v, i) => expect(v).toBeCloseTo(lab[i]!, 4))
    numbers(convertColor(hex, 'evenlch')).forEach((v, i) => expect(v).toBeCloseTo(lch[i]!, i === 2 ? 1 : 4))
  })

  it('is the default space of convertColor', () => {
    expect(convertColor('#d92b4b')).toBe(convertColor('#d92b4b', 'evenlch'))
    expect(convertColor('#d92b4b')).toMatch(/^evenlch\(/)
  })

  it('brings 8-bit colors back unchanged', () => {
    for (let n = 0; n < 4096; n++) {
      const hex = `#${(Math.imul(n, 0x9e3779b9) >>> 8).toString(16).padStart(6, '0')}`
      expect(convertColor(convertColor(hex, 'evenlch')!, 'hex')).toBe(hex)
      expect(convertColor(convertColor(hex, 'evenlab')!, 'hex')).toBe(hex)
    }
  })

  it('compiles authored colors to native CSS', () => {
    const out = transformCss('a { color: evenlch(.62 .15 250); --b: EVENLAB(50% -25% .1 / 40%); }')
    expect(out).toBe(
      `a { color: ${convertColor('evenlch(.62 .15 250)', 'oklch')}; --b: ${convertColor('evenlab(.5 -.1 .1 / .4)', 'oklch')}; }`,
    )
    expect(out).not.toMatch(/evenl/i)
    expect(convertColor('evenlch(.5 none none)', 'hex')).toBe(convertColor('evenlab(.5 0 0)', 'hex'))
  })

  it('keeps the lightness, and so the contrast, of colors outside sRGB', () => {
    for (let hue = 0; hue < 360; hue += 15) {
      const [l] = numbers(convertColor(convertColor(`evenlch(.5 .8 ${hue})`, 'hex')!, 'evenlch'))
      expect(Math.abs(l! - 0.5)).toBeLessThan(0.004)
    }
  })

  it('counts authored colors apart from legacy colors', () => {
    const stats = auditCss('color: evenlch(.5 .1 20); background: red;')
    expect(stats.evenlabCount).toBe(1)
    expect(stats.legacyCount).toBe(1)
  })

  it('leaves dynamic values, other names and selectors alone', () => {
    for (const css of [
      'a { color: evenlch(var(--l) .1 20); }',
      'a { color: evenlch(from red l c h); }',
      'a { color: my-evenlch(.5 .1 20); }',
      '.evenlch(2) { top: 0; }',
    ]) {
      expect(transformCss(css)).toBe(css)
    }
  })

  it('warns in Vite about calls that browsers could not read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const plugin = okColor()
      await plugin.transform?.('a { color: evenlch(.5 .1 20); /* evenlch(var(--l)) */ }', 'ok.css')
      await plugin.transform?.('<script>evenlch(x)</script><style>a { color: evenlch(.5 .1 20) }</style>', 'ok.vue')
      expect(warn).not.toHaveBeenCalled()
      await plugin.transform?.('a { color: evenlch(var(--l) .1 20); }', 'left.css')
      expect(warn).toHaveBeenCalledOnce()
    } finally {
      warn.mockRestore()
    }
  })
})

describe('evenlab gradients', () => {
  it('adds stops along the straight Evenlab line', () => {
    const [p, q] = [REFERENCE[0]![1], REFERENCE[2]![1]]
    const out = gradient('linear-gradient(red, blue)')
    const added = [...out.matchAll(/(oklch\([^)]*\)) ([\d.]+)%/g)]
    expect(added.length).toBeGreaterThan(0)
    for (const [, color, position] of added) {
      const hex = numbers(convertColor(color!, 'evenlab'))
      hex.forEach((v, i) => expect(v).toBeCloseTo(p[i]! + ((q[i]! - p[i]!) * Number(position)) / 100, 2))
    }
    expect(transformCss(`background: ${out};`)).toBe(`background: ${out};`)
  })

  it('places added stops between authored positions and keeps their unit', () => {
    const positions = (css: string) => [...gradient(css).matchAll(/\) (-?[\d.]+)(%|px|deg|turn)/g)].map((m) => Number(m[1]))
    for (const css of [
      'linear-gradient(red 10px, lime 1500px)',
      'linear-gradient(red -20%, blue 120%)',
      'conic-gradient(red, lime 90deg, blue)',
    ]) {
      const found = positions(css)
      expect(found.length).toBeGreaterThan(2)
      expect(found).toEqual([...found].sort((a, b) => a - b))
    }
    expect(positions('linear-gradient(red 10px, lime 1500px)').at(-1)).toBe(1500)
  })

  it('pins a stop without a position to where CSS would have put it', () => {
    expect(gradient('linear-gradient(red, lime, blue)')).toContain(`${convertColor('lime', 'oklch')} 50%`)
    expect(gradient('linear-gradient(red, currentColor, blue)')).toContain('currentColor 50%')
  })

  it('weights see-through colors as CSS does', () => {
    const out = gradient('linear-gradient(#ff000040, #0000ff)')
    const [, alpha, position] = out.match(/\/ ([\d.]+)\) ([\d.]+)%/)!
    expect(Number(alpha)).toBeCloseTo(64 / 255 + (1 - 64 / 255) * (Number(position) / 100), 3)
  })

  it.each([
    'linear-gradient(red 50%, blue 50%)',
    'linear-gradient(red, transparent)',
    'linear-gradient(red, 30%, blue)',
    'linear-gradient(red, calc(10% + 5px), blue)',
    'linear-gradient(red calc(10%), blue)',
    'linear-gradient(red 10px, blue)',
    'linear-gradient(red 10px, blue 50%)',
    'linear-gradient(red, var(--more), blue)',
    'linear-gradient(red, $stops, blue)',
    'linear-gradient(red, /* note */ blue)',
  ])('only names the interpolation space for %s', (css) => {
    const plain = css
      .replace('gradient(', 'gradient(in oklab, ')
      .replace('red', convertColor('red', 'oklch')!)
      .replace('blue', convertColor('blue', 'oklch')!)
    expect(gradient(css)).toBe(plain)
  })
})

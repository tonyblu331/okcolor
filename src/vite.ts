import type { Plugin } from 'vite'
import { transformCss } from './wasm.js'
import { writeCompileResult } from './token/compiler.js'
import type { CssOptions } from './engine.js'
import type { OkColorOptions } from './types.js'

const CSS_RE = /\.(css|scss|sass|less|styl|stylus)$/i
const STYLE_RE = /\.(vue|svelte|astro)$/i
const STYLE_BLOCK_RE = /(<style[^>]*>)([\s\S]*?)(<\/style>)/gi
// Browsers know neither function, so a call that is left over loses its declaration.
const EVENLAB_LEFT_RE = /(?<![\w-])evenl(?:ab|ch)\s*\(/i
const STYLE_QUERY_RE = /(?:^|[?&#])type=style(?:$|[&#])/i

function cleanUrl(id: string): string {
  return id.split(/[?#]/, 1)[0] ?? id
}

function isViteVirtualStyle(id: string, file: string): boolean {
  if (!STYLE_RE.test(file)) return false
  const query = id.slice(file.length)
  return STYLE_QUERY_RE.test(query)
}

function isQueriedId(id: string, file: string): boolean {
  return id.length > file.length
}

function warnTransformFailed(id: string, error: unknown): void {
  console.warn(`[okcolor] transform failed for ${id}:`, error instanceof Error ? error.message : error)
}

function warnEvenlabLeft(id: string, css: string): void {
  if (!EVENLAB_LEFT_RE.test(css) || !EVENLAB_LEFT_RE.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) return
  console.warn(
    `[okcolor] ${id}: an evenlab() or evenlch() call could not be compiled and browsers cannot read it. Use literal values, without var(), calc() or "from".`,
  )
}

export function okColor(options?: OkColorOptions): Plugin {
  const name = 'okcolor'
  const cache = new Map<string, { code: string; output: string | undefined }>()
  const cssOptions = { ignoreComment: options?.ignoreComment }

  return {
    name,
    enforce: 'pre',

    async buildStart() {
      if (!options?.input || !options.output) return
      await writeCompileResult(options.input, {
        output: options.output,
        reportPath: options.reportPath,
        targets: options.targets,
        recipes: options.recipes,
        audit: options.audit,
      })
    },

    async transform(code, id) {
      const file = cleanUrl(id)
      const isCss = CSS_RE.test(file) || isViteVirtualStyle(id, file)
      const isStyle = STYLE_RE.test(file) && !isQueriedId(id, file)
      if (!isCss && !isStyle) return undefined

      const cached = cache.get(id)
      if (cached?.code === code) return cached.output

      let output: string | undefined

      if (isCss) {
        try {
          const transformed = transformCss(code, cssOptions)
          output = transformed === code ? undefined : transformed
          warnEvenlabLeft(id, transformed)
        } catch (e) {
          warnTransformFailed(id, e)
          output = undefined
        }
      } else {
        const transformed = transformEmbeddedStyles(code, id, cssOptions)
        output = transformed === code ? undefined : transformed
      }

      cache.set(id, { code, output })
      return output
    },
  }
}

function transformEmbeddedStyles(source: string, id: string, options: CssOptions): string {
  return source.replace(STYLE_BLOCK_RE, (_match, open, css, close) => {
    try {
      const transformed = transformCss(css, options)
      warnEvenlabLeft(id, transformed)
      return open + transformed + close
    } catch (e) {
      warnTransformFailed(id, e)
      return _match
    }
  })
}

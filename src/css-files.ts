import { readdirSync, realpathSync, statSync } from 'node:fs'
import type { Dirent, Stats } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

const CSS_EXTS = new Set(['.css', '.scss', '.sass', '.less', '.styl', '.stylus', '.vue', '.svelte', '.astro'])
const EMBEDDED_STYLE_EXTS = new Set(['.vue', '.svelte', '.astro'])
const STYLE_BLOCK_RE = /<style[^>]*>([\s\S]*?)<\/style>/gi
const CONCURRENCY = 32

function isSkippedDirectory(name: string): boolean {
  return name === 'node_modules' || name.startsWith('.')
}

function isCssFileName(name: string): boolean {
  return CSS_EXTS.has(extname(name).toLowerCase())
}

function warnSkippedPath(path: string, reason: unknown): void {
  console.warn(`Warning: skipped ${path}:`, reason instanceof Error ? reason.message : String(reason))
}

/** Every stylesheet and component under `dir`, following links once. */
export function findCssFiles(dir: string, results: string[] = [], visitedDirs = new Set<string>()): string[] {
  let realDir: string
  try {
    realDir = realpathSync(dir)
  } catch (e) {
    warnSkippedPath(dir, e)
    return results
  }

  if (visitedDirs.has(realDir)) return results
  visitedDirs.add(realDir)

  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    warnSkippedPath(dir, e)
    return results
  }

  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!isSkippedDirectory(entry.name)) findCssFiles(full, results, visitedDirs)
    } else if (entry.isFile() && isCssFileName(entry.name)) {
      results.push(full)
    } else if (entry.isSymbolicLink()) {
      let st: Stats
      try {
        st = statSync(full)
      } catch (e) {
        warnSkippedPath(full, e)
        continue
      }
      if (st.isDirectory()) {
        if (!isSkippedDirectory(entry.name)) findCssFiles(full, results, visitedDirs)
      } else if (st.isFile() && isCssFileName(entry.name)) {
        results.push(full)
      }
    }
  }
  return results
}

/** The CSS in a file, on the same lines as in the file. */
function extractStyles(content: string, file: string): string {
  if (!EMBEDDED_STYLE_EXTS.has(extname(file).toLowerCase())) return content
  let css = ''
  let end = 0
  for (const match of content.matchAll(STYLE_BLOCK_RE)) {
    const start = match.index + match[0].indexOf('>') + 1
    css += content.slice(end, start).replace(/[^\n]+/g, '') + match[1]
    end = start + match[1]!.length
  }
  return css
}

function getReasonPath(reason: unknown): string {
  if (typeof reason === 'object' && reason !== null && 'path' in reason) {
    const path = reason.path
    if (typeof path === 'string') return path
  }
  return 'unknown file'
}

/** Runs `fn` on the CSS of each file. Files that cannot be read are reported and left out. */
export async function processFiles<T>(
  files: string[],
  fn: (css: string, file: string) => T,
): Promise<Array<{ file: string; result: T }>> {
  const results: Array<{ file: string; result: T }> = []
  for (let i = 0; i < files.length; i += CONCURRENCY) {
    const chunk = files.slice(i, i + CONCURRENCY)
    const batch = await Promise.allSettled(
      chunk.map(async (file) => {
        const css = extractStyles(await readFile(file, 'utf-8'), file)
        if (!css.trim()) return null
        return { file, result: fn(css, file) }
      }),
    )
    for (const item of batch) {
      if (item.status === 'fulfilled' && item.value) {
        results.push(item.value)
      } else if (item.status === 'rejected') {
        console.warn(
          `Warning: failed to process ${getReasonPath(item.reason)}:`,
          item.reason instanceof Error ? item.reason.message : String(item.reason),
        )
      }
    }
  }
  return results
}

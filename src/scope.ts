import { processFiles } from './css-files.js'

export interface ScopeIssue {
  file: string
  line: number
  message: string
  severity: 'warn' | 'error'
}

/** Finds colors that are probably mistakes, line by line. */
export async function findColorIssues(files: string[]): Promise<ScopeIssue[]> {
  const issues: ScopeIssue[] = []

  const entries = await processFiles(files, (css) => css.split('\n'))
  for (const { file, result: lines } of entries) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const lineNum = i + 1

      // Only check property values (after `:`) for bad hex to avoid id selector false positives
      const propValue = /[^;{}]*:([^;{}]*)/.exec(line)
      const hexTarget = propValue ? propValue[1] : line
      const badHex = hexTarget.match(
        /#[a-fA-F0-9]{1,2}(?![a-fA-F0-9])|[#][a-fA-F0-9]{5}(?![a-fA-F0-9])|[#][a-fA-F0-9]{7}(?![a-fA-F0-9])/g,
      )
      if (badHex) {
        issues.push({ file, line: lineNum, message: `Malformed hex color: ${badHex[0]}`, severity: 'error' })
      }

      if (
        /rgb\([^)]*\d+%?[^)]*\d+\)/.test(line) &&
        !/rgb\(\s*\d+(\s*,\s*\d+){2,3}\s*\)/.test(line) &&
        !/rgb\(\s*\d+(\s+\d+){2,3}\s*\)/.test(line) &&
        !/calc\(/i.test(line)
      ) {
        issues.push({ file, line: lineNum, message: 'Potentially malformed rgb() syntax', severity: 'warn' })
      }

      const lowContrast = /color:\s*#ffffff.*background(?:-color)?:\s*#f{1,3}/i.test(line)
      if (lowContrast) {
        issues.push({ file, line: lineNum, message: 'Potentially low-contrast color combination', severity: 'warn' })
      }
    }
  }
  return issues
}

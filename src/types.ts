import type { CssOptions } from './engine.js'
import type { OkColorCompileOptions } from './token/types.js'

/** Options for the okColor Vite plugin. With `input` and `output` it also compiles tokens. */
export interface OkColorOptions extends CssOptions, OkColorCompileOptions {
  /** Token JSON to compile when the build starts. */
  input?: string
  /** Where to write the compiled CSS. */
  output?: string
  /** Where to write the JSON report. */
  reportPath?: string
}

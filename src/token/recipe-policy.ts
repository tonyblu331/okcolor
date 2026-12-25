import type { OkColorCompileOptions, RecipeName, RecipeOptions, TargetOptions } from './types.js'
import { isRecipeName, RECIPE_NAMES } from './types.js'

export interface TokenRecipePolicyInput {
  tokenName: string
  tokenRecipe?: string
  targetConfig: TargetOptions
  recipes?: OkColorCompileOptions['recipes']
}

export interface TokenRecipePolicy {
  config: RecipeOptions
  recipe?: RecipeName
  gradeRecipe: RecipeName
}

export function resolveTokenRecipePolicy(input: TokenRecipePolicyInput): TokenRecipePolicy {
  const recipeConfig = resolveTokenRecipeConfig(input.tokenName, input.tokenRecipe, input.recipes)
  const config = { ...input.targetConfig, ...recipeConfig }
  const recipe = resolveConfiguredRecipe(config.recipe ?? config.intent, input.tokenName)

  return {
    config,
    recipe,
    gradeRecipe: recipe ?? 'premium',
  }
}

function resolveTokenRecipeConfig(
  tokenName: string,
  tokenRecipe: string | undefined,
  recipes: OkColorCompileOptions['recipes'],
): RecipeOptions | undefined {
  if (!tokenRecipe) return undefined

  const configured = recipes?.[tokenRecipe]
  if (configured) return configured

  if (!isRecipeName(tokenRecipe)) {
    throw new Error(
      `Unknown okcolor recipe "${tokenRecipe}" for token "${tokenName}". Define options.recipes["${tokenRecipe}"] or use: ${RECIPE_NAMES.join(', ')}`,
    )
  }

  if (tokenRecipe === 'literal') return { strategy: 'convert', recipe: tokenRecipe }
  return { strategy: 'grade', recipe: tokenRecipe }
}

function resolveConfiguredRecipe(value: unknown, tokenName: string): RecipeName | undefined {
  if (value == null) return undefined
  if (isRecipeName(value)) return value
  throw new Error(`Unsupported okcolor recipe "${String(value)}" for token "${tokenName}". Use: ${RECIPE_NAMES.join(', ')}`)
}

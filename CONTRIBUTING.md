# Contributing

Thanks for your interest in contributing to okcolor!

## Development Setup

You need:
- [Node.js](https://nodejs.org/) >= 22.18 (the published package runs on 18)
- [Blood](https://github.com/anomalyco/blood) 0.0.23, Clang 18 and LLD 18, for the engine

```bash
# Install dependencies
npm install

# Build
npm run build

# Run tests
npm test
npm run test:engine

# Lint & format
npm run lint
npm run format
```

## Project Structure

```
├── packages/
│   ├── core-wasm/     # The engine: Blood, compiled to WebAssembly
│   └── docs/          # Astro Starlight documentation site
├── src/               # TypeScript source (Vite plugin, CLI, token compiler)
├── test/              # TypeScript test suite
└── dist/              # Compiled output (generated)
```

## Pull Request Process

1. Fork the repository and create a branch
2. Make your changes with tests
3. Ensure `npm run test:engine` and `npm test` pass
4. Update documentation if your change is user-facing
5. Open a PR against `main`

## Commit Messages

We follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` — new feature
- `fix:` — bug fix
- `perf:` — performance improvement
- `docs:` — documentation only
- `refactor:` — code change that neither fixes a bug nor adds a feature
- `test:` — adding or correcting tests

## Questions?

Open a [discussion](https://github.com/tonyblu331/okcolor/discussions) or [issue](https://github.com/tonyblu331/okcolor/issues).

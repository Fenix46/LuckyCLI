# Contributing to LuckyCLI

Thank you for your interest in contributing to **LuckyCLI**! Bug fixes, provider adapters, tools, graph extractors, tests, and documentation improvements are all welcome.

> If you are using an AI coding agent on this repository, make sure it reads [`AGENTS.md`](AGENTS.md) first.

## Quick setup

Requires **Node.js ≥ 22**.

```bash
git clone https://github.com/Fenix46/LuckyCLI.git
cd LuckyCLI
npm install
npm run typecheck && npm test && npm run build
```

Run the TUI directly from source without building:

```bash
npm run dev
```

## Architecture boundaries

LuckyCLI is an npm monorepo with two packages:

- `packages/core` (`@luckycli/core`): provider-agnostic agent engine. **Must never import from `@luckycli/cli`.**
- `packages/cli` (`@luckycli/cli`): TUI, headless commands, ACP server, browser native host.

Provider SDKs (`@anthropic-ai/sdk`, `openai`, `@google/genai`, etc.) are allowed **only** inside `packages/core/src/providers/impl/`.

## Adding a provider or tool

- **New provider:** add an adapter under `packages/core/src/providers/impl/<name>/`, register metadata in `packages/core/src/providers/catalog.ts`, and wire the factory in `packages/core/src/providers/index.ts`.
- **New built-in tool:** create a Zod-typed tool in `packages/core/src/tools/builtin/` and register it in `packages/core/src/tools/builtin/index.ts`.

## Pull request checklist

1. Create a focused branch off `main` (`feat/<topic>`, `fix/<topic>`, `chore/<topic>`).
2. Keep changes scoped to one logical change. Do not add new dependencies without discussing it in an issue first.
3. Never weaken types (`any`, `@ts-ignore`, `@ts-expect-error`).
4. Add or update unit tests (mock transports — never make live API calls in `npm test`). Tests automatically run with an isolated `HOME` via `scripts/vitest-setup.ts`.
5. Ensure all three checks pass from the repo root:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
6. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat(scope): ...`, `fix(scope): ...`, `chore(scope): ...`).

For larger features or architectural changes, please open an issue first so we can align on the design.

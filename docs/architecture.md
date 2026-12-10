# Architecture & Embedding `@luckycli/core`

## Design

Everything speaks one **canonical message format** (`packages/core/src/providers/types.ts`). Each provider is an adapter that translates to and from its own wire protocol; nothing outside `packages/core/src/providers/impl/` imports a provider SDK, and `@luckycli/core` never imports from `@luckycli/cli`.

```
┌──────────────┐     AgentEvent      ┌──────────────┐
│  CLI / ACP   │ ◀───────────────────│    Agent     │   the loop
└──────────────┘                     │   (agent/)   │
                canonical request /  └──────┬───────┘
                stream events               │          ToolRegistry
                                     ┌──────▼─────────┐  ┌──────────────┐
                                     │  Providers     │  │  Tools       │
                                     │  claude        │  │  files/shell │
                                     │  openai(-oauth)│  │  graph/tasks │
                                     │  gemini        │  │  skills/plan │
                                     │  antigravity   │  │  sub-agents  │
                                     │  local/gateway │  │  MCP tools   │
                                     └────────────────┘  └──────────────┘
```

| Layer | Path | Responsibility |
|-------|------|----------------|
| Providers | `packages/core/src/providers` | Canonical types; one adapter per provider |
| Tools | `packages/core/src/tools` | Zod-typed tools, registry, permissions, file-state ledger |
| Agent | `packages/core/src/agent` | Provider ⇄ tool loop, compaction, context upkeep, verification |
| Prompts | `packages/core/src/prompts` | Composable, capability-gated system prompt sections |
| Graph · Skills · MCP · LSP · Hooks | `packages/core/src/{graph,skills,mcp,lsp,hooks}` | Tree-sitter knowledge graph, skill discovery, MCP client, LSP manager, lifecycle hooks |
| Config · Sessions | `packages/core/src/{config,session}` | Settings resolution, trust, session persistence |
| CLI | `packages/cli/src` | Ink TUI, headless CLI commands, ACP server, browser native host |

- **Add a provider:** one adapter under `providers/impl/`, a catalog entry in `providers/catalog.ts`, and a factory registration in `providers/index.ts`.
- **Add a tool:** one Zod-typed tool file registered in `tools/builtin/index.ts`.

## Embedding `@luckycli/core`

```ts
import { Agent, defaultToolRegistry, getProvider, resolveConfig } from "@luckycli/core";

const config = resolveConfig({ provider: "claude", model: "claude-sonnet-5-5" });
const provider = getProvider(config.provider!, config.credentials!);

const agent = new Agent({
  provider,
  model: config.model!,
  tools: defaultToolRegistry(),
  system: config.system,
  permissions: config.permissions,
});

for await (const event of agent.send("List the TypeScript files in src/")) {
  if (event.type === "text") process.stdout.write(event.delta);
}
```

## Development

Requires **Node.js ≥ 22**.

```bash
npm install
npm run typecheck   # tsc --build across workspaces
npm test            # vitest run
npm run build       # tsc --build (emits dist/)
npm run dev         # run the TUI directly with tsx
```

Standalone binaries for macOS, Linux, and Windows are compiled with Bun via `bun run scripts/build.ts`.

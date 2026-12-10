# Using LuckyCLI from Your Editor (ACP)

LuckyCLI implements the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), allowing any ACP-compatible editor to spawn `lucky acp` as an external coding agent with streaming replies, inline diffs before approval, plan/task updates, session sharing, and unsaved buffer access.

## Setup

Authenticate once from the terminal (`lucky`), then point your editor at `lucky acp`:

### Zed (`settings.json`)

```json
{
  "agent_servers": {
    "LuckyCLI": { "command": "lucky", "args": ["acp"] }
  }
}
```

### JetBrains IDEs, Neovim & VS Code

- **JetBrains IDEs:** add a custom agent with command `lucky acp` in AI Chat agent settings.
- **Neovim:** configure `lucky acp` in an ACP plugin (e.g. CodeCompanion or avante.nvim).
- **VS Code:** launch `lucky acp` through a community ACP extension.

Use `lucky acp -p <provider> -m <model>` to override the stored default. ACP speaks on `stdout` and logs to `stderr`.

## In-editor features

- **Live diffs before approval:** permission requests include diffs computed against your unsaved editor buffers when exposed over ACP.
- **Unified provider/model picker:** switch across any configured `provider/model` pair mid-conversation while keeping history.
- **Slash commands:** `/graph [build|rebuild]`, `/status`, `/context`, `/compact`, `/thinking on|off`.
- **`_meta` extensions:** `dev.luckycli/usage` (turn input/output tokens) and `dev.luckycli/context` (model, token counter, window, used tokens, cache reads/writes) on `session/prompt` responses.

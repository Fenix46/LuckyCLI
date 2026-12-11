<h1 align="center">LuckyCLI</h1>

<p align="center">
  <img src="assets/mascot.png" alt="LuckyCLI mascot — a lucky black cat hugging a terminal" width="180">
</p>

<p align="center">
  <strong>Single-binary, vendor-neutral terminal coding agent with an embedded tree-sitter Knowledge Graph.</strong><br>
  Switch between 11 cloud and local providers mid-session without losing your conversation.
</p>

<p align="center">
  <a href="https://github.com/Fenix46/LuckyCLI/actions/workflows/ci.yml"><img src="https://github.com/Fenix46/LuckyCLI/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Fenix46/LuckyCLI/releases/latest"><img src="https://img.shields.io/github/v/release/Fenix46/LuckyCLI" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="Apache-2.0 License"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg" alt="Node.js >= 22">
</p>

<p align="center">
  <code>claude</code> · <code>chatgpt</code> · <code>gemini</code> · <code>antigravity</code> · <code>openai</code> · <code>openrouter</code> · <code>opencode zen</code> · <code>ollama</code> · <code>llama.cpp</code> · <code>vllm</code> · <code>openai-compatible</code>
</p>

<p align="center">
  <img src="assets/screenshot-conversation.png" alt="LuckyCLI fixing a bug: streaming reply, tool calls tree with inline diff, test run and status bar" width="820">
</p>

---

## Why LuckyCLI?

Most coding agents lock you into one model vendor and burn tokens re-reading files on every turn. LuckyCLI is built differently:

- **One binary, zero lock-in.** Prebuilt standalone binaries for macOS, Linux, and Windows (no Node.js required). Switch provider or model mid-session (`/model`, `/provider`) while keeping full conversation history.
- **Built-in tree-sitter Knowledge Graph (15+ languages).** Parses files, symbols, imports, and calls locally at zero API cost (`.lucky/graph/`), so the agent queries callers and impact instead of blindly grepping — and you can explore it yourself with `lucky graph view` even without an API key.
- **Engineered for token efficiency.** Prompt caching across turns, read-before-edit ledger (no duplicate file reads), bounded/persisted command outputs, deferred MCP tool loading (`tool_search`), automatic compaction, and warm session resumes.
- **Works where you work.** Full terminal TUI, headless CI mode (`lucky run`), and **Agent Client Protocol (`lucky acp`)** for Zed, JetBrains, Neovim, and VS Code with live diffs against unsaved editor buffers.
- **Safety by default.** Approval prompts, 4 approval modes (`Shift+Tab`: ask / accept edits / auto / plan), command rules, filesystem sandbox, destructive-command & SSRF guards, and trusted-folder isolation for `.mcp.json`.
- **Open standards ready.** MCP client (stdio + Streamable HTTP + OAuth + `.mcp.json`), `SKILL.md` skills, `AGENTS.md` / `CLAUDE.md` instructions, LSP, lifecycle hooks, and parallel sub-agents.

---

## Install

**macOS / Linux** (ARM64 & x64):

```bash
curl -fsSL https://raw.githubusercontent.com/Fenix46/LuckyCLI/main/install.sh | bash
```

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/Fenix46/LuckyCLI/main/install.ps1 | iex
```

Both installers verify the binary's SHA-256 checksum against the release's `SHA256SUMS`. LuckyCLI also supports self-updates (`lucky update --apply` / `/update`).

**From source** (requires Node.js ≥ 22):

```bash
git clone https://github.com/Fenix46/LuckyCLI.git && cd LuckyCLI
npm install && npm run build
npm link --workspace @luckycli/cli
```

---

## 60-Second Quick Start

Try the local knowledge graph immediately — **no API key required**:

```bash
cd your-project
lucky graph build
lucky graph view            # opens interactive HTML map of files, symbols & calls
lucky graph impact MyClass  # lists everything that depends on MyClass
```

Start an interactive coding session (first run guides you through provider, auth, model, and theme):

```bash
lucky                                   # interactive setup & TUI
lucky -p ollama -m qwen2.5              # local model via Ollama
lucky -p claude -m claude-sonnet-5-5    # Anthropic Claude
lucky -p openai -m gpt-4.1              # OpenAI API key
lucky -c                                # resume this project's latest session
lucky run "Fix the failing unit tests"  # headless single-prompt mode (CI/scripts)
lucky acp                               # serve ACP on stdio for Zed / JetBrains / Neovim
```

---

## Screenshots

<details>
<summary>View more screenshots (welcome screen, working turn, approval prompt, slash menu, status, light theme)</summary>

| | |
|---|---|
| ![Welcome](assets/screenshot-welcome.png) | ![Working](assets/screenshot-working.png) |
| ![Approval](assets/screenshot-approval.png) | ![Commands](assets/screenshot-commands.png) |
| ![Status](assets/screenshot-status.png) | ![Light theme](assets/screenshot-light.png) |

</details>

---

## Documentation

| Guide | What it covers |
|-------|----------------|
| [Providers, Models & Config](docs/providers.md) | All 11 providers, OAuth vs API keys, local models, `~/.luckycli/`, env vars |
| [REPL, Tools, Safety & Token Efficiency](docs/repl-and-tools.md) | Shortcuts, slash commands, built-in tools, hooks, LSP, Chrome bridge, safety model |
| [MCP Servers & Skills](docs/mcp-and-skills.md) | Adding/importing MCP servers, `.mcp.json`, OAuth, `SKILL.md` & Markdown commands |
| [Editor Integration (ACP)](docs/editors.md) | Setup for Zed, JetBrains, Neovim, and VS Code over `lucky acp` |
| [Architecture & Library API](docs/architecture.md) | Monorepo layout, embedding `@luckycli/core`, development & build commands |
| [Knowledge Graph Benchmark](docs/graph-benchmark.md) | Early real-LLM comparison (graph on vs off) |

---

## CLI Cheat Sheet

| Command | Description |
|---------|-------------|
| `lucky` | Start the interactive TUI (`-p`, `-m`, `-c`, `--resume [id]`, `--sessions`, `--setup`) |
| `lucky run <prompt>` | Headless execution (`--file <path>`, `--format text\|json\|jsonl`) |
| `lucky graph build\|rebuild\|view\|impact\|mcp` | Build, inspect, query, or serve the tree-sitter knowledge graph over MCP |
| `lucky mcp list\|add\|add-json\|import\|status\|login` | Manage MCP servers |
| `lucky skill list\|search\|add\|import\|enable\|disable` | Manage `SKILL.md` skills |
| `lucky verify` · `lucky review [head]` | Run project checks or review the current diff |
| `lucky browser install\|status\|uninstall` | Manage the Chrome native messaging bridge |
| `lucky acp` | Run the Agent Client Protocol server on stdio |
| `lucky update` | Check for or apply binary updates |

---

## Contributing & Security

Contributions are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request.
For security reports and credential-handling details, see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)

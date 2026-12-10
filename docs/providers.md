# Providers, Models & Configuration

LuckyCLI talks to eleven model providers behind one canonical message format, so you can switch provider or model mid-session without losing your conversation.

## Provider support

The methods marked **✅ Verified** have been exercised end-to-end against the live service; the others are implemented and unit-tested with mocked transports.

| Provider | Display name | Auth | Status |
|----------|--------------|------|--------|
| `openai-oauth` | ChatGPT | Browser OAuth (ChatGPT Plus/Pro) | ✅ Verified |
| `claude` | Anthropic Claude | Browser OAuth (Pro/Max/Team/Enterprise) | ✅ Verified |
| `claude` | Anthropic Claude | API key (`ANTHROPIC_API_KEY`) | Implemented |
| `gemini` | Google Gemini | Browser OAuth (personal Google account) | ✅ Verified |
| `gemini` | Google Gemini | API key (Google AI Studio) | ✅ Verified |
| `gemini` | Google Gemini | Vertex AI (GCP project) | Implemented |
| `antigravity` | Google Antigravity | Browser OAuth | ✅ Verified |
| `openai` | OpenAI | API key (`OPENAI_API_KEY`, optional `OPENAI_BASE_URL`) | Implemented |
| `openrouter` | OpenRouter | API key | Implemented |
| `opencode-zen` | opencode Zen | API key (optional) | Implemented |
| `ollama` | Ollama (local) | Daemon URL (default `http://localhost:11434`) | Implemented |
| `llamacpp` | llama.cpp (local) | `llama-server` URL (default `http://localhost:8080`) | Implemented |
| `vllm` | vLLM (local) | Server URL (default `http://localhost:8000`) | Implemented |
| `openai-compatible` | OpenAI-compatible (custom) | Base URL + optional API key | Implemented |

> OAuth logins open a browser window and capture the callback locally. Tokens are stored in `~/.luckycli/config.json` (written `0600`) and refreshed automatically.

> ⚠️ **Claude OAuth disclaimer.** The Claude browser login authenticates an **Anthropic subscription account (Claude Pro / Max)**, not an API key. Using a subscription account this way may be against Anthropic's Terms of Service and **could result in your account being rate-limited, suspended or banned.** This project is an independent, unofficial client and is **not affiliated with or endorsed by Anthropic**. You use the Claude OAuth method entirely at your own risk. If in doubt, use an `ANTHROPIC_API_KEY` instead.

## Local models

For local servers the context window drives the context meter and automatic compaction. LuckyCLI asks the server when it can (llama.cpp's `/props`, Ollama, vLLM) and lets you type it during setup otherwise. If it stays unknown, the agent still compacts at a fixed ceiling (160k tokens), so long sessions never grow without bound.

## Models

Defaults in **bold**. Use `/model` in the REPL or `-m` on the CLI to switch.

- **ChatGPT** (`openai-oauth`): **gpt-6-astra**, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-5.5. Live catalog & context window from the Codex backend (`/model --refresh` re-fetches).
- **Claude** (`claude`): claude-opus-5-5, **claude-sonnet-5-5**, claude-fable-5-1, claude-haiku-4-5, claude-sonnet-5, claude-opus-5, claude-fable-5, claude-opus-4-8, claude-opus-4-7, claude-opus-4-6, claude-sonnet-4-6. Supports effort levels (`low` → `max`) and `/thinking on|off`.
- **Gemini** (`gemini`): gemini-3.1-pro-preview, gemini-3.1-flash-lite, gemini-3-pro-preview, gemini-3-flash-preview, **gemini-2.5-pro**, gemini-2.5-flash, gemma-4-31b-it, gemma-4-26b-a4b-it.
- **Antigravity** (`antigravity`): **Gemini 3.8 Flash**, Gemini 3.7 Flash, Gemini 3.6 Flash, Gemini 3.1 Pro, Claude Sonnet 4.6 (Thinking), Claude Opus 4.6 (Thinking), GPT-OSS 120B (Medium), checked against your account's live catalog.
- **OpenAI** (`openai`): **gpt-4o**, gpt-4o-mini, gpt-4.1, o4-mini.
- **OpenRouter, opencode Zen, Ollama, llama.cpp, vLLM, OpenAI-compatible**: models reported by the service or server (Ollama suggests `llama3.1`, `qwen2.5`, `mistral`, `gemma2`).

## Configuration & data

Everything LuckyCLI stores lives in `~/.luckycli/` (overrideable via `LUCKY_HOME`):

| Path | Contents |
|------|----------|
| `config.json` | Provider, model, credentials, theme, tool permissions, MCP servers, trusted folders (`0600`) |
| `sessions/` | Saved conversations |
| `skills/` | Globally installed skills |
| `agents/` | Sub-agent profiles |
| `tasks/` | Task lists per session |
| `mcp-auth.json` | MCP OAuth tokens (`0600`) |

In a project, LuckyCLI uses `.lucky/` (graph, memory, `config.json`, project skills) and reads `AGENTS.md`, `CLAUDE.md`, `.mcp.json` and `.claude/skills/` if present. To start over, delete `~/.luckycli/config.json` and run `lucky` again.

## Environment variables

| Variable | Effect |
|----------|--------|
| `LUCKY_HOME` | Override `~/.luckycli` state directory |
| `LUCKY_PROVIDER`, `LUCKY_MODEL` | Default provider and model |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `GEMINI_API_KEY`, `OLLAMA_BASE_URL` | Provider credentials |
| `LUCKY_REASONING_EFFORT`, `LUCKY_THINKING` | Reasoning effort; Claude adaptive thinking (`on`/`off`) |
| `LUCKY_TEMPERATURE`, `LUCKY_MAX_TOKENS` | Sampling temperature and output cap |
| `LUCKY_TOOL_PERMISSIONS` | e.g. `exec=deny,apply_patch=allow,mcp_*=ask` |
| `LUCKY_COMMAND_RULES` | e.g. `allow=npm test;deny=git push --force*` |
| `LUCKY_AUTO_VERIFY=off` | Don't run checks automatically in auto mode |
| `LUCKY_NOTIFY=off` | No bell when a long turn finishes |
| `LUCKY_DISABLE_UPDATE_CHECK=1` | Skip the startup update check |
| `LUCKY_DISABLE_HOOKS=1` | Disable all lifecycle hooks |
| `LUCKY_LSP_FILE` | Override `.lsp.json` path |
| `LUCKY_SKILL_CATALOG_URL` | Custom skill catalog URL |
| `LUCKY_SYSTEM` | Replace the whole system prompt |
| `LUCKY_PROMPT_<SECTION>` | Replace one section (`IDENTITY`, `AGENCY`, `CODE_STYLE`, `OBJECTIVITY`, `TOOLS`, `SAFETY`, `TOOL_USE`, `SKILLS`, `OUTPUT_STYLE`, `ENVIRONMENT`, `PROJECT`, `SUMMARIZATION`) |

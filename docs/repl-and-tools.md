# REPL, Tools, Safety & Token Efficiency

## The REPL

Replies stream in with tool calls rendered as a tree — action, target, outcome, duration, inline diffs for edits, and output tails for shell commands. Prompts typed mid-turn are **queued** and run in order when the turn finishes (`Esc` interrupts and returns them to the input).

### Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Enter` | Send the message; with the slash menu open, run the highlighted command |
| `Option/Alt + Enter` (macOS) · `Ctrl + Enter` (Win/Linux) | Insert a newline |
| `Esc` | Close the menu first; press again to clear the input, or interrupt the running turn |
| `Shift + Tab` | Cycle approval mode: ask before edits → accept edits → auto → plan |
| `Ctrl + C` | Cancel a running turn, or quit when idle |
| `↑` / `↓` | Move in menus/pickers; recall earlier prompts when closed |
| `Tab` | Complete the highlighted command or argument |
| `Ctrl + O` | Expand the task list |

Readline editing (`Ctrl+A`/`E`, `Ctrl+U`/`K`, `Ctrl+W`, `Alt+←/→`), large paste folding (`[Pasted text #N]`), and drag-and-drop image attachments are built in.

### Slash commands

| Command | Description |
|---------|-------------|
| `/model`, `/provider` | Switch model or provider mid-session (alias `/setup`) |
| `/thinking on\|off` | Toggle Claude adaptive thinking |
| `/status`, `/context`, `/compact` | Account/quota/context status and manual compaction |
| `/resume`, `/fork [n]`, `/sessions` | Resume, branch, or list saved sessions |
| `/diff [all]`, `/copy [n]` | Review session diffs or copy a reply to clipboard |
| `/checkpoint`, `/checkpoints`, `/undo`, `/restore` | Save, list, and restore file checkpoints |
| `/verify`, `/review` | Run project checks or review the current diff |
| `/task`, `/agents`, `/rules` | Manage tasks, sub-agent profiles, and shell command rules |
| `/graph`, `/worktree`, `/browser`, `/hooks` | Knowledge graph, git worktrees, Chrome bridge, and hooks |
| `/skill`, `/mcp` | Skills and MCP management panels |
| `/theme`, `/config`, `/update`, `/keys`, `/help`, `/exit` | Interface, config, self-updater, and help |

Typing `/` opens a fuzzy-matching menu with inline ghost completion and argument completion (`/theme`, `/model`, `/skill use`, `/mcp inspect`). Every enabled skill is also registered as `/<skill-name>`.

## Built-in tools

Tools are Zod-typed and converted to JSON Schema per provider. Read-only tools run without asking; side-effecting tools ask according to the approval mode.

| Tool | Default | What it does |
|------|---------|--------------|
| `read_file` | allow | Read a file or line range (up to 2,000 lines per call) |
| `list_dir` · `glob` · `grep` | allow | List directories, match file globs, search file contents |
| `graph_query` · `graph_overview` | allow | Query the project knowledge graph (find, callers, callees, neighbors, impact) |
| `http_fetch` | allow | Fetch public HTTP/HTTPS URLs (blocks private/metadata IPs) |
| `web_search` | allow | Search via Brave (`BRAVE_SEARCH_API_KEY`), Tavily (`TAVILY_API_KEY`), or custom endpoint |
| `lsp` | allow | Language server: diagnostics, hover, definition, references, symbols |
| `task_create` · `task_update` · `task_list` · `task_get` | allow | Structured task tracking |
| `present_plan` · `ask_user` | allow | Interactive plan approval and clarifying questions |
| `spawn_agent` | allow | Delegate sub-tasks to parallel sub-agents (each with its own provider/model) |
| `project_memory` | allow | Persist per-project notes in `.lucky/` |
| `skill_search` · `skill_load` · `tool_search` | allow | Discover and load skills or deferred MCP tools |
| `verify` · `process` | allow | Run project checks; inspect/stop background processes |
| `write_file` · `edit_file` · `apply_patch` · `notebook_edit` | ask | Write/edit files, apply unified diffs, edit Jupyter notebooks |
| `exec` · `PowerShell` | ask | Run shell commands (with `background: true` for long-running servers) |
| `computer` | ask | macOS Accessibility UI inspection and input |
| `mcp__lucky_browser__*` | ask | Chrome tabs & page actions via native messaging bridge |

Mutation tools enforce a **fresh read** of existing files: editing a file the model hasn't read (or that changed on disk since) is refused with a clear error.

## Safety model

- **Approval prompts:** `Allow once` / `Allow always` (session-scoped) / `Reject`.
- **Approval modes (`Shift+Tab`):** *ask before edits*, *accept edits*, *auto* (still asks for risky shell commands like pushes, deploys, `curl | sh`, destructive commands), and *plan* (read-only until plan approval).
- **Command rules:** `/rules allow|ask|deny <pattern>` or `LUCKY_COMMAND_RULES` checks every segment of `&&`/`;`/`|` chains.
- **Filesystem sandbox:** rejects paths escaping the working directory.
- **Destructive-command guard & SSRF guard:** blocks dangerous shell patterns and private/metadata network addresses.
- **Trusted folders:** repo-local `.mcp.json` and `.lucky/config.json` permissions only activate after you explicitly trust the folder.

## Token efficiency

- **Prompt caching:** 4 ephemeral breakpoints on Claude (system, tools, transcript, previous step) and stable cache keys on ChatGPT.
- **Bounded & persisted outputs:** long command outputs are trimmed to 30k chars with the full text saved under `.lucky/tool-results/`.
- **Old tool results cleared:** past half the compaction threshold, older large tool results are replaced with short pointers while keeping the newest eight intact.
- **Read ledger:** re-reading an unchanged file range returns a pointer instead of duplicating content.
- **Cached tool schemas & deferred MCP tools:** large MCP catalogs stay out of the prompt until discovered via `tool_search`.
- **Automatic compaction & warm resumes:** summarizes older turns at 75% of the window (or 160k tokens) and reuses cached system prompts when resuming within an hour.

## Hooks, LSP & Browser bridge

- **Hooks:** configure `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `PreCompact`, `PostCompact`, `SessionStart`, `SessionEnd` in `~/.luckycli/config.json` or `.lucky/hooks.json`. Supports `command`, `http`, and `prompt` hooks (compatible with Claude Code's `hookSpecificOutput`).
- **LSP:** configure language servers in `.lsp.json` or `~/.luckycli/config.json` (`lsp` key). Servers launch lazily on the first `lsp` call.
- **Chrome native bridge:** run `lucky browser install`, load `lucky-chrome-extension` unpacked in `chrome://extensions`, and use `/browser` or `lucky browser status`.

## Project instructions, memory & sessions

- Automatically loads `AGENTS.md` and `CLAUDE.md` from repo root to working directory, plus `.lucky/memory` and `.lucky/config.json`.
- Sessions are saved per project under `~/.luckycli/sessions/` and resumed via `lucky -c`, `lucky --resume [id]`, or `/fork`.

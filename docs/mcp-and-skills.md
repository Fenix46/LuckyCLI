# MCP Servers, Skills & Custom Slash Commands

## Skills (`SKILL.md`)

A **skill** is a folder containing a `SKILL.md` (or `skill.md`) with frontmatter and instructions, plus any scripts or references it needs.

```markdown
---
name: release-flow
description: Cut a versioned release with a changelog and a tag
---

1. Decide the next version from the changes since the last tag (semver)…
```

LuckyCLI discovers skills in its canonical roots and standard cross-agent compatibility roots (project shadows global; canonical shadows compatibility):

| Location | Scope | Kind |
|----------|-------|------|
| `.lucky/skills/<name>/` | Project | Canonical |
| `.agents/skills/<name>/` | Project | Cross-agent standard |
| `.claude/skills/<name>/` | Project | Claude Code compatibility |
| `~/.luckycli/skills/<name>/` | Global | Canonical |
| `~/.agents/skills/<name>/` | Global | Cross-agent standard |
| `~/.claude/skills/<name>/` | Global | Claude Code compatibility |

### Managing skills

Use `/skill` in the REPL or the CLI:

```bash
lucky skill list
lucky skill add ./path/to/skill
lucky skill add owner/repo --skill release-flow
lucky skill add docker-build
lucky skill import ~/.agents/skills/my-skill
lucky skill enable release-flow
lucky skill disable release-flow
lucky skill remove release-flow
```

Every enabled skill is listed to the model (loaded on demand with `skill_load`) and registered as `/<skill-name>` in the slash menu.

## Markdown slash commands

LuckyCLI reads Markdown commands from `.lucky/commands`, `.claude/commands`, `~/.luckycli/commands`, and `~/.claude/commands` (e.g. `.lucky/commands/db/migrate.md` → `/db:migrate`), supporting `$ARGUMENTS` and positional `$1`, `$2`, … placeholders.

## MCP servers

LuckyCLI is an [MCP](https://modelcontextprotocol.io) client supporting **local** (stdio) and **remote** (Streamable HTTP with SSE fallback) servers. Servers connect in the background at startup.

### Adding and managing servers

```bash
lucky mcp add files -- npx -y @modelcontextprotocol/server-filesystem .
lucky mcp add github --env GITHUB_TOKEN=… -- npx -y @modelcontextprotocol/server-github
lucky mcp add docs https://mcp.example.com/mcp --header "Authorization: Bearer …"
lucky mcp add-json docs --file server.json
lucky mcp list
lucky mcp status
lucky mcp inspect <name>
lucky mcp login <name>     # OAuth + PKCE (tokens stored 0600 in ~/.luckycli/mcp-auth.json)
lucky mcp logout <name>
lucky mcp remove docs
```

### Importing from Claude Code, Claude Desktop, or Cursor

```bash
lucky mcp import --dry-run
lucky mcp import                 # imported disabled by default
lucky mcp import --from cursor --enable
```

### Project `.mcp.json`

Project servers can live in `.mcp.json` (both `{ "mcpServers": { … } }` and bare map shapes) or under `mcp` in `.lucky/config.json`, with `${VAR}` and `${VAR:-default}` expansion. Project servers only activate in trusted folders.

Connected MCP server prompts are exposed as `/mcp__<server>__<prompt>` slash commands.

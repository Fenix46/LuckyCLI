# Security Policy

## Reporting a vulnerability

If you discover a security vulnerability in LuckyCLI (for example, a sandbox escape, SSRF bypass, credential leak, or unsafe command execution), please **do not** open a public GitHub issue.

Instead, report it privately via GitHub Security Advisories:
- Go to the repository's **Security** tab → **Report a vulnerability**.

Please include:
- A clear description of the issue and its impact.
- Minimal steps to reproduce (or a proof of concept).
- Affected version (`lucky --version`) and OS.

We will acknowledge receipt promptly and coordinate a fix before public disclosure.

## Security model overview

- **Credentials:** API keys and OAuth tokens are stored locally in `~/.luckycli/config.json` and `~/.luckycli/mcp-auth.json` with `0600` permissions (overrideable via `LUCKY_HOME`). Never commit credentials or `.env` files.
- **Trusted folders:** Repository-level `.mcp.json` servers and `.lucky/config.json` permissions only activate after you explicitly trust the directory.
- **Filesystem & command guards:** File tools are sandboxed to the working directory; shell execution enforces approval modes, command rules, and a destructive-command guard; `http_fetch` blocks loopback, private ranges, and cloud metadata endpoints.
- **Binary verification:** `install.sh`, `install.ps1`, and `lucky update --apply` verify SHA-256 checksums against the release `SHA256SUMS` before installing.
- **Unofficial OAuth note:** Consumer browser OAuth integrations (e.g. Claude Pro/Max) are unofficial and provided at your own risk; prefer official API keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`) for production or shared environments.

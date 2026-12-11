#!/usr/bin/env node
import "dotenv/config";
// Keep this before any React-importing module — see env.ts (dev React leaks
// PerformanceMeasure entries on every render; production build does not).
// This file must contain no JSX: tsc hoists the automatic `react/jsx-runtime`
// import above every other import, which would load React (in dev mode, since
// NODE_ENV is not set yet) before env.js runs — pairing a development React
// with the production reconciler, which silently renders nothing.
import "./env.js";
import { parseArgs } from "node:util";
import render from "./vendor/ink/root.js";
import React from "react";
import {
  buildAndSaveGraph,
  graphDirPath,
  blastRadius,
  impactOf,
  latestSession,
  listSessions,
  loadSession,
  renderGraphHtml,
  resolveConfig,
  startGraphMcpServer,
  tryLoadGraph,
  type Session,
} from "@luckycli/core";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Root } from "./ui/Root.js";
import { runAcpCommand } from "./acp/acp-cli.js";
import { runMcpCommand } from "./mcp-cli.js";
import { runSkillCommand } from "./skill-cli.js";
import { runBrowserNativeHost } from "./browser/native-host.js";
import { runBrowserCommand } from "./browser/browser-cli.js";
import { runUpdateCommand } from "./update-cli.js";
import { runCommand } from "./run-cli.js";
import { runReviewCommand, runVerifyCommand } from "./workflow-cli.js";
import { blastRadiusLines, graphImpactLines } from "./graph-cli.js";
import { cleanupStaleBinary } from "@luckycli/core";

const HELP = `lucky — a multi-provider terminal agent

Usage: lucky [options]

On first run, lucky asks you to pick a provider and enter its key, then
remembers your choice in ~/.luckycli/config.json. No .env required.

Options:
  -p, --provider  claude | openai | openai-oauth | gemini | antigravity | ollama |
                  llamacpp | vllm | openai-compatible | openrouter | opencode-zen
  -m, --model     model id (provider-specific)
  -c, --continue  resume this project's most recent session
      --resume [id]  resume a session; with no id, pick one interactively
      --sessions  list this project's saved sessions and exit
      --setup     force the provider switcher
  -h, --help      show this help

Commands:
  acp                   serve the Agent Client Protocol on stdio (for ACP editors)
  graph build [path]    build the project knowledge graph into .lucky/graph
  graph rebuild [path]  rebuild it from scratch
  graph view [path]     render the graph as interactive HTML to explore
  graph impact <query>  show a symbol's graph dependencies and what transitively
                        depends on it (--depth N, default 3)
  mcp list              list configured MCP servers
  mcp add <name> -- <command> [args]
                        add a local MCP server (--env KEY=VALUE before --)
  mcp add <name> <url>  add a remote MCP server (--header 'Name: value')
  mcp add-json <name> '<json>'
                        add a server from a JSON entry (--file <path> or -)
  mcp remove <name>     remove an MCP server from your config
  mcp status            connect to each MCP server and report status
  mcp inspect <name>    show prompts and resources exposed by a server
  mcp login <name>      authorize a remote MCP server via OAuth
  mcp logout <name>     forget a remote MCP server's stored tokens
  mcp import            import servers from Claude Code, Claude Desktop or Cursor
                        (disabled; --enable, --force, --dry-run, --from <source>)
  skill list            list installed skills (lucky, .agents and .claude roots)
  skill add <path>      install a skill folder or a single SKILL.md
  skill add <owner/repo> install the skill(s) in a git repository
  skill add <name>      install a skill from the catalog
  skill remove <name>   remove a skill installed in ~/.luckycli/skills
  skill enable|disable <name>
  skill search <query>  search the catalog
  browser install       install the Chrome native messaging host
  browser status        show the host, browser manifests and live bridge
  browser uninstall     remove the host and manifests
  update                check for a newer release
  update --apply        download, verify, and install the latest release
  update --auto <mode>  set auto-update: off | notify | auto (default auto)
  run <prompt>          run one prompt without the interactive TUI
  run --file <path>     read the prompt from a file or stdin
  run --format <mode>   text | json | jsonl output
  verify                run configured project checks
  review [head]         review the current project diff
`;

/** `lucky --sessions`: this project's sessions, plus a count of the rest. */
function printSessions(): void {
  const sessions = listSessions({ cwd: process.cwd() });
  const elsewhere = listSessions().length - sessions.length;
  const others =
    elsewhere > 0
      ? `${elsewhere} more in other projects — run lucky from that folder, or /resume and press tab.\n`
      : "";
  if (sessions.length === 0) {
    process.stdout.write(`No saved sessions for this project yet.\n${others}`);
    return;
  }
  for (const s of sessions) {
    const when = new Date(s.updatedAt).toISOString().replace("T", " ").slice(0, 16);
    const title = s.title ?? "(untitled)";
    process.stdout.write(
      `${s.id}  ${when}  ${s.provider}/${s.model}  ${s.messageCount} msgs  ${title}\n`,
    );
  }
  process.stdout.write(others);
}

/** `lucky graph view [path]` — render the existing graph to interactive HTML. */
async function runGraphView(target: string): Promise<void> {
  const graph = await tryLoadGraph(target);
  if (!graph) {
    process.stderr.write(
      `No graph found for ${target}. Run "lucky graph build" first.\n`,
    );
    process.exit(1);
    return;
  }
  const outPath = join(graphDirPath(target), "view.html");
  await writeFile(outPath, renderGraphHtml(graph), "utf8");
  process.stdout.write(
    `Rendered ${graph.nodes.length} nodes, ${graph.edges.length} edges to\n${outPath}\n`,
  );
}

/** `lucky graph build|rebuild|view [path]` — graph subcommands; print and exit (no TUI). */
async function runGraphCommand(args: string[]): Promise<void> {
  const [sub, ...rest] = args;
  if (sub === "impact") {
    const depthAt = rest.indexOf("--depth");
    const depth = depthAt >= 0 ? Number(rest[depthAt + 1]) : 3;
    const positional = depthAt >= 0 ? rest.filter((_, i) => i !== depthAt && i !== depthAt + 1) : rest;
    const query = positional[0];
    const target = positional[1] ?? ".";
    if (!query || !Number.isInteger(depth) || depth < 1 || depth > 10) {
      process.stderr.write("Usage: lucky graph impact <query> [path] [--depth 1-10]\n");
      process.exit(1);
      return;
    }
    const graph = await tryLoadGraph(target);
    if (!graph) {
      process.stderr.write(
        `No graph found for ${target}. Run "lucky graph build" first.\n`,
      );
      process.exit(1);
      return;
    }
    const impacts = impactOf(graph, query);
    const lines = graphImpactLines(query, impacts);
    for (const impact of impacts) {
      lines.push("", ...blastRadiusLines(impact.node.label, blastRadius(graph, impact.node.id, { maxDepth: depth }), depth));
    }
    lines.forEach((line) => process.stdout.write(`${line}\n`));
    if (lines.length === 1 && lines[0]?.startsWith("No graph nodes matched")) {
      process.exit(1);
    }
    return;
  }

  const target = rest[0] ?? ".";
  if (sub === "mcp") {
    await startGraphMcpServer(target);
    return;
  }
  if (sub === "view") {
    await runGraphView(target);
    return;
  }
  if (sub !== "build" && sub !== "rebuild") {
    process.stderr.write(
      `Unknown graph command "${sub ?? ""}". Usage: lucky graph build|rebuild|view|mcp [path]|impact <query> [path]\n`,
    );
    process.exit(1);
  }

  process.stdout.write(`Building graph for ${target} ...\n`);
  const summary = await buildAndSaveGraph(target, {
    onProgress: ({ file, index, total }) => {
      process.stdout.write(`  [${index}/${total}] ${file}\n`);
    },
  });

  process.stdout.write(
    `\nDone — ${summary.nodeCount} nodes, ${summary.edgeCount} edges ` +
      `from ${summary.fileCount} files.\n` +
      `Saved to ${summary.path}\n`,
  );
  if (summary.droppedEdges > 0) {
    process.stdout.write(`(${summary.droppedEdges} unresolved edges dropped)\n`);
  }
  for (const { file, reason } of summary.skipped) {
    process.stderr.write(`  skipped ${file}: ${reason}\n`);
  }
}

function main(): void {
  const rawArgs = process.argv.slice(2);

  // Remove the `<binary>.old` a previous Windows self-update left behind (a
  // running .exe can only be moved aside, not deleted). Best-effort.
  cleanupStaleBinary(process.execPath);

  // Subcommands are handled before the TUI path (they print and exit).
  if (rawArgs[0] === "graph") {
    runGraphCommand(rawArgs.slice(1)).catch((err) => {
      process.stderr.write(`graph command failed: ${err instanceof Error ? err.message : err}\n`);
      process.exit(1);
    });
    return;
  }

  if (rawArgs[0] === "acp") {
    runAcpCommand(rawArgs.slice(1))
      .then((code) => {
        if (code !== 0) process.exit(code);
      })
      .catch((err) => {
        process.stderr.write(`acp server failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "browser" && rawArgs[1] === "host") {
    // Hidden: Chrome spawns this as the native messaging host. stdout is the
    // protocol, so every human-facing line goes to stderr.
    runBrowserNativeHost()
      .then(() => {
        process.exit(0);
      })
      .catch((err) => {
        process.stderr.write(`browser host failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "browser") {
    runBrowserCommand(rawArgs.slice(1))
      .then((code) => {
        if (code !== 0) process.exit(code);
      })
      .catch((err) => {
        process.stderr.write(`browser command failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "mcp") {
    runMcpCommand(rawArgs.slice(1))
      .then((code) => {
        if (code !== 0) process.exit(code);
      })
      .catch((err) => {
        process.stderr.write(`mcp command failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "skill" || rawArgs[0] === "skills") {
    runSkillCommand(rawArgs.slice(1))
      .then((code) => {
        if (code !== 0) process.exit(code);
      })
      .catch((err) => {
        process.stderr.write(`skill command failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "update" || rawArgs[0] === "upgrade") {
    runUpdateCommand(rawArgs.slice(1))
      .then((code) => {
        if (code !== 0) process.exit(code);
      })
      .catch((err) => {
        process.stderr.write(`update failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "run") {
    runCommand(rawArgs.slice(1))
      .then((code) => { if (code !== 0) process.exit(code); })
      .catch((err) => {
        process.stderr.write(`run failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  if (rawArgs[0] === "verify" || rawArgs[0] === "review") {
    const command = rawArgs[0] === "verify" ? runVerifyCommand : runReviewCommand;
    command(rawArgs.slice(1))
      .then((code) => { if (code !== 0) process.exit(code); })
      .catch((err) => {
        process.stderr.write(`${rawArgs[0]} failed: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
      });
    return;
  }

  const { values, positionals } = parseArgs({
    options: {
      provider: { type: "string", short: "p" },
      model: { type: "string", short: "m" },
      continue: { type: "boolean", short: "c" },
      resume: { type: "boolean" },
      sessions: { type: "boolean" },
      setup: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(HELP);
    return;
  }

  if (values.sessions) {
    printSessions();
    return;
  }

  // Resolve which session (if any) to resume, and whether to show the picker.
  let resume: Session | undefined;
  let pickResume = false;
  const resumeId = positionals[0];

  if (values.resume && resumeId) {
    const session = loadSession(resumeId);
    if (!session) {
      process.stderr.write(`No session found with id "${resumeId}".\n`);
      process.exit(1);
    }
    resume = session;
  } else if (values.resume) {
    // --resume with no id: pick interactively in the TUI.
    if (listSessions().length === 0) {
      process.stderr.write("No saved sessions to resume.\n");
      process.exit(1);
    }
    pickResume = true;
  } else if (values.continue) {
    // Continue means "where I left off here": the latest session of this project.
    const latest = latestSession({ cwd: process.cwd() });
    if (!latest) {
      process.stderr.write("No saved sessions to continue in this project.\n");
      process.exit(1);
    }
    resume = loadSession(latest.id);
  }

  const config = resolveConfig({
    ...(values.provider ? { provider: values.provider } : {}),
    ...(values.model ? { model: values.model } : {}),
    // A resumed session pins its own provider/model unless overridden via flags.
    ...(!values.provider && resume ? { provider: resume.provider } : {}),
    ...(!values.model && resume ? { model: resume.model } : {}),
  });

  // Render into the terminal's NORMAL screen (no alternate buffer). The Ink
  // fork's LogUpdate handles this: content taller than the viewport scrolls
  // into the native terminal scrollback and is treated as immutable, so the
  // conversation stays on screen after exit (like Claude Code's default, and
  // unlike an alt-screen which is discarded on quit). Only the live tail
  // (prompt + footer + streaming reply) redraws in place. The transcript grows
  // freely — no ScrollBox, no height constraint, no mouse tracking needed since
  // the terminal owns scrolling.
  void render(
    React.createElement(Root, {
      config,
      forceSetup: values.setup === true,
      ...(resume ? { resume } : {}),
      ...(pickResume ? { pickResume: true } : {}),
    }),
  );
}

main();

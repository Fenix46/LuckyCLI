/**
 * Reproducible Knowledge-Graph benchmark: Graph ON vs Graph OFF.
 *
 * Runs a fixed suite of codebase-navigation tasks against any configured
 * LuckyCLI provider/model using @luckycli/core directly (read-only tools only),
 * measuring total input tokens, cache reads, output tokens, tool calls, and
 * wall-clock latency with and without the tree-sitter knowledge graph.
 *
 * Usage:
 *   npx tsx scripts/bench-graph.ts --provider ollama --model qwen2.5
 *   npx tsx scripts/bench-graph.ts --provider claude --model claude-sonnet-5-5 --runs 2
 *   npx tsx scripts/bench-graph.ts --dry-run
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Agent,
  GraphContextEnricher,
  ToolRegistry,
  buildSystemPromptFromContext,
  getProvider,
  globTool,
  graphOverviewTool,
  graphQueryTool,
  grepTool,
  listDirTool,
  loadGraph,
  readFileTool,
  resolveConfig,
  type ProviderId,
} from "@luckycli/core";

export interface BenchmarkTask {
  id: string;
  category: "targeted" | "cross-file" | "overview";
  prompt: string;
}

export const DEFAULT_TASKS: readonly BenchmarkTask[] = [
  {
    id: "find-definition",
    category: "targeted",
    prompt:
      "Where is the Agent class defined and what are its public methods? Cite exact file paths and line numbers.",
  },
  {
    id: "find-callers",
    category: "targeted",
    prompt:
      "Which files call loadStoredConfig or saveStoredConfig? List the call sites with file paths.",
  },
  {
    id: "impact-analysis",
    category: "cross-file",
    prompt:
      "If I change the ToolResult type or ToolRegistry.execute signature, which files in the repository are impacted?",
  },
  {
    id: "cross-file-flow",
    category: "cross-file",
    prompt:
      "Trace how a slash command typed in the TUI reaches its handler and executes. Name the key files and functions.",
  },
  {
    id: "provider-boundary",
    category: "cross-file",
    prompt:
      "How are model providers registered and instantiated? Confirm whether any file outside packages/core/src/providers/impl/ imports a provider SDK.",
  },
  {
    id: "repo-overview",
    category: "overview",
    prompt:
      "Give a concise architectural overview of this repository, highlighting the most central modules and package boundaries.",
  },
];

interface RunMetrics {
  taskId: string;
  mode: "graph-on" | "graph-off";
  run: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  toolCalls: number;
  graphToolCalls: number;
  durationMs: number;
  answerChars: number;
  error?: string;
}

interface CliArgs {
  provider?: ProviderId;
  model?: string;
  cwd: string;
  taskIds?: string[];
  runs: number;
  out?: string;
  dryRun: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    cwd: process.cwd(),
    runs: 1,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--provider" && next) {
      args.provider = next as ProviderId;
      i++;
    } else if (flag === "--model" && next) {
      args.model = next;
      i++;
    } else if (flag === "--cwd" && next) {
      args.cwd = resolve(next);
      i++;
    } else if (flag === "--tasks" && next) {
      args.taskIds = next.split(",").map((s) => s.trim()).filter(Boolean);
      i++;
    } else if (flag === "--runs" && next) {
      const n = Number(next);
      if (Number.isInteger(n) && n > 0) args.runs = n;
      i++;
    } else if (flag === "--out" && next) {
      args.out = resolve(next);
      i++;
    } else if (flag === "--dry-run") {
      args.dryRun = true;
    } else if (flag === "-h" || flag === "--help") {
      console.log(
        [
          "Usage: npx tsx scripts/bench-graph.ts [options]",
          "",
          "Options:",
          "  --provider <id>       Provider id (e.g. ollama, claude, openai, gemini)",
          "  --model <id>          Model id",
          "  --cwd <path>          Target repository path (default: cwd)",
          "  --tasks <id1,id2>     Comma-separated task ids to run",
          "  --runs <n>            Repetitions per task/mode (default: 1)",
          "  --out <file.json>     Write raw JSON metrics to file",
          "  --dry-run             Print benchmark plan without calling any LLM",
        ].join("\n"),
      );
      process.exit(0);
    }
  }
  return args;
}

function createReadOnlyRegistry(withGraph: boolean): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(readFileTool);
  registry.register(listDirTool);
  registry.register(globTool);
  registry.register(grepTool);
  if (withGraph) {
    registry.register(graphOverviewTool);
    registry.register(graphQueryTool);
  }
  return registry;
}

async function runSingle(opts: {
  providerId: ProviderId;
  model: string;
  credentials: NonNullable<ReturnType<typeof resolveConfig>["credentials"]>;
  cwd: string;
  task: BenchmarkTask;
  withGraph: boolean;
  run: number;
}): Promise<RunMetrics> {
  const provider = getProvider(opts.providerId, opts.credentials);
  const tools = createReadOnlyRegistry(opts.withGraph);
  const system = buildSystemPromptFromContext({
    environment: {
      cwd: opts.cwd,
      platform: process.platform,
      date: new Date().toISOString().slice(0, 10),
    },
    hasGraph: opts.withGraph,
  });
  const enricher = opts.withGraph ? new GraphContextEnricher(opts.cwd) : undefined;
  const agent = new Agent({
    provider,
    model: opts.model,
    tools,
    cwd: opts.cwd,
    system,
    maxSteps: 30,
    ...(enricher ? { enrichTurn: (text) => enricher.enrich(text) } : {}),
  });

  const startedAt = Date.now();
  let toolCalls = 0;
  let graphToolCalls = 0;
  let answerChars = 0;
  let error: string | undefined;

  try {
    for await (const event of agent.send(opts.task.prompt)) {
      if (event.type === "tool_start") {
        toolCalls += 1;
        if (event.name === "graph_query" || event.name === "graph_overview") {
          graphToolCalls += 1;
        }
      } else if (event.type === "text") {
        answerChars += event.delta.length;
      } else if (event.type === "error") {
        error = event.message;
      }
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const usage = agent.totalTokenUsage;
  const inputTokens = usage.inputTokens;
  const cacheReadTokens = usage.cacheReadTokens ?? 0;
  const outputTokens = usage.outputTokens;
  return {
    taskId: opts.task.id,
    mode: opts.withGraph ? "graph-on" : "graph-off",
    run: opts.run,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    toolCalls,
    graphToolCalls,
    durationMs: Date.now() - startedAt,
    answerChars,
    ...(error ? { error } : {}),
  };
}

function pctDelta(onVal: number, offVal: number): string {
  if (offVal === 0) return "n/a";
  const delta = ((onVal - offVal) / offVal) * 100;
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(1)}%`;
}

function formatMarkdownTable(tasks: readonly BenchmarkTask[], results: RunMetrics[]): string {
  const lines = [
    "| Task | Tokens (ON / OFF) | Token Δ | Tool Calls (ON / OFF) | Time s (ON / OFF) |",
    "|------|-------------------|---------|-----------------------|-------------------|",
  ];
  let sumOnTok = 0;
  let sumOffTok = 0;
  let sumOnTools = 0;
  let sumOffTools = 0;
  let sumOnMs = 0;
  let sumOffMs = 0;

  for (const task of tasks) {
    const onRuns = results.filter((r) => r.taskId === task.id && r.mode === "graph-on");
    const offRuns = results.filter((r) => r.taskId === task.id && r.mode === "graph-off");
    const avg = (arr: RunMetrics[], fn: (m: RunMetrics) => number) =>
      arr.length ? Math.round(arr.reduce((s, r) => s + fn(r), 0) / arr.length) : 0;

    const onTok = avg(onRuns, (r) => r.totalTokens);
    const offTok = avg(offRuns, (r) => r.totalTokens);
    const onTools = avg(onRuns, (r) => r.toolCalls);
    const offTools = avg(offRuns, (r) => r.toolCalls);
    const onMs = avg(onRuns, (r) => r.durationMs);
    const offMs = avg(offRuns, (r) => r.durationMs);

    sumOnTok += onTok;
    sumOffTok += offTok;
    sumOnTools += onTools;
    sumOffTools += offTools;
    sumOnMs += onMs;
    sumOffMs += offMs;

    lines.push(
      `| \`${task.id}\` | ${onTok.toLocaleString()} / ${offTok.toLocaleString()} | ${pctDelta(onTok, offTok)} | ${onTools} / ${offTools} | ${(onMs / 1000).toFixed(1)}s / ${(offMs / 1000).toFixed(1)}s |`,
    );
  }

  lines.push(
    `| **Total** | **${sumOnTok.toLocaleString()} / ${sumOffTok.toLocaleString()}** | **${pctDelta(sumOnTok, sumOffTok)}** | **${sumOnTools} / ${sumOffTools}** | **${(sumOnMs / 1000).toFixed(1)}s / ${(sumOffMs / 1000).toFixed(1)}s** |`,
  );
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tasks = args.taskIds?.length
    ? DEFAULT_TASKS.filter((t) => args.taskIds!.includes(t.id))
    : DEFAULT_TASKS;

  if (tasks.length === 0) {
    console.error(`No matching tasks. Available: ${DEFAULT_TASKS.map((t) => t.id).join(", ")}`);
    process.exit(1);
  }

  const graph = await loadGraph(args.cwd);
  if (!graph) {
    console.error(`No knowledge graph found in ${args.cwd}. Run \`lucky graph build\` first.`);
    process.exit(1);
  }

  if (args.dryRun) {
    console.log(
      `Dry run OK — graph loaded (${graph.nodes.length} nodes, ${graph.edges.length} edges), ${tasks.length} tasks × ${args.runs} run(s) × 2 modes:`,
    );
    for (const task of tasks) {
      console.log(`  - [${task.category}] ${task.id}`);
    }
    return;
  }

  const resolved = resolveConfig({
    ...(args.provider ? { provider: args.provider } : {}),
    ...(args.model ? { model: args.model } : {}),
  });
  if (!resolved.provider || !resolved.model || !resolved.credentials) {
    console.error("Missing provider/model/credentials. Pass --provider and --model or run `lucky` setup first.");
    process.exit(1);
  }

  console.log(
    `Running Knowledge Graph benchmark (${resolved.provider}/${resolved.model}) on ${args.cwd} (${graph.nodes.length} nodes, ${graph.edges.length} edges)…\n`,
  );

  const results: RunMetrics[] = [];
  for (const task of tasks) {
    for (let run = 1; run <= args.runs; run++) {
      for (const withGraph of [true, false]) {
        const mode = withGraph ? "graph-on" : "graph-off";
        process.stdout.write(`  → ${task.id} [run ${run}/${args.runs}, ${mode}] ... `);
        const metrics = await runSingle({
          providerId: resolved.provider,
          model: resolved.model,
          credentials: resolved.credentials,
          cwd: args.cwd,
          task,
          withGraph,
          run,
        });
        results.push(metrics);
        console.log(
          `${metrics.totalTokens.toLocaleString()} tok, ${metrics.toolCalls} tools, ${(metrics.durationMs / 1000).toFixed(1)}s${metrics.error ? ` (ERROR: ${metrics.error})` : ""}`,
        );
      }
    }
  }

  console.log("\n## Results\n");
  console.log(formatMarkdownTable(tasks, results));

  if (args.out) {
    writeFileSync(
      args.out,
      `${JSON.stringify({ provider: resolved.provider, model: resolved.model, cwd: args.cwd, results }, null, 2)}\n`,
      "utf8",
    );
    console.log(`\nSaved raw metrics to ${args.out}`);
  }
}

void main();

import { z } from "zod";
import {
  type BlastRadius,
  type GraphNode,
  type Neighbor,
  type RankedNode,
  blastRadius,
  callersOf,
  calleesOf,
  neighborsOf,
  nodesInFile,
  renderRepoMap,
  resolveNodes,
  suggestNodes,
  summarize,
  tryLoadGraph,
} from "../../graph/index.js";
import { defineTool } from "../types.js";

const NO_GRAPH =
  "No project graph found. Run `lucky graph build` to create one in .lucky/graph/.";

/** "label (kind) — path:L42" for one node; external libs are marked. */
function formatNode(node: GraphNode): string {
  if (node.external) return `${node.label} (external ${node.kind})`;
  const where = node.sourceLocation ? `${node.sourceFile}:${node.sourceLocation}` : node.sourceFile;
  return `${node.label} (${node.kind}) — ${where}`;
}

export const graphQueryTool = defineTool({
  name: "graph_query",
  description:
    "Query the project knowledge graph instead of reading files. Resolves a " +
    "symbol name, module name, or file path and returns where it is and how it " +
    "connects. Use this first to locate definitions, callers, and call targets " +
    "cheaply before opening source. Results may include external library nodes " +
    "(marked external) a file imports. Relations: 'find' (default, where a symbol " +
    "is defined), 'callers', 'callees', 'neighbors' (all links), 'file' (symbols " +
    "declared in a file path), 'impact' (everything that transitively depends on " +
    "it, up to 3 hops, plus the files involved — check this before changing a " +
    "shared function, type or module). When the name isn't an exact match, returns the " +
    "closest symbols as suggestions to re-query — prefer that over grepping.",
  readonly: true,
  concurrencySafe: true,
  schema: z.object({
    query: z.string().describe("Symbol name, module name, or repo-relative file path."),
    relation: z
      .enum(["find", "callers", "callees", "neighbors", "file", "impact"])
      .optional()
      .describe("What to return about the query (default 'find')."),
  }),
  async execute({ query, relation = "find" }, ctx) {
    const graph = await tryLoadGraph(ctx.cwd);
    if (!graph) return { content: NO_GRAPH };

    if (relation === "file") {
      const nodes = nodesInFile(graph, query);
      return { content: list(`Symbols in ${query}`, nodes.map(formatNode)) };
    }

    const matches = resolveNodes(graph, query);
    if (matches.length === 0) {
      // No exact hit — offer the closest symbols so the model refines the query
      // instead of falling back to grep + reading whole files.
      const suggestions = suggestNodes(graph, query);
      if (suggestions.length === 0) {
        return { content: `No node found for "${query}", and nothing similar in the graph.` };
      }
      return {
        content: list(
          `No exact match for "${query}". Did you mean (re-run graph_query with one of these)`,
          suggestions.map(formatNode),
        ),
      };
    }
    if (relation === "find") {
      return { content: list(`Matches for "${query}"`, matches.map(formatNode)) };
    }

    const lines: string[] = [];
    for (const node of matches) {
      if (relation === "impact") {
        lines.push(impactSection(node, blastRadius(graph, node.id)));
      } else if (relation === "callers") {
        lines.push(section(`Callers of ${formatNode(node)}`, callersOf(graph, node.id).map(formatNode)));
      } else if (relation === "callees") {
        lines.push(section(`Called by ${formatNode(node)}`, calleesOf(graph, node.id).map(formatNode)));
      } else {
        lines.push(neighborSection(node, neighborsOf(graph, node.id)));
      }
    }
    return { content: lines.join("\n\n") };
  },
});

export const graphOverviewTool = defineTool({
  name: "graph_overview",
  description:
    "Summarize the project knowledge graph: file/node/edge counts, how much is " +
    "the project's own code vs external dependencies, the most connected project " +
    "symbols ('god nodes'), and the most-used external libraries. Use this to " +
    "orient yourself in an unfamiliar codebase before diving into files.",
  readonly: true,
  concurrencySafe: true,
  schema: z.object({
    limit: z
      .number()
      .int()
      .positive()
      .max(50)
      .optional()
      .describe("How many god nodes / modules to list (default 10)."),
  }),
  async execute({ limit = 10 }, ctx) {
    const graph = await tryLoadGraph(ctx.cwd);
    if (!graph) return { content: NO_GRAPH };

    const o = summarize(graph, limit);
    const kinds = Object.entries(o.kindCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => `${count} ${kind}`)
      .join(", ");

    const repoMap = renderRepoMap(graph, 2_000);
    const parts = [
      `Project graph: ${o.fileCount} files, ${o.nodeCount} nodes, ${o.edgeCount} edges.`,
      `${o.internalNodeCount} project nodes, ${o.externalNodeCount} external dependency nodes.`,
      `Project code by kind: ${kinds}.`,
      section("Most connected symbols (project code)", o.godNodes.map(formatRanked)),
      section("Most used external libraries", o.topModules.map(formatRanked)),
      ...(repoMap ? [`Repo map (top files & exports):\n${repoMap}`] : []),
    ];
    return { content: parts.join("\n\n") };
  },
});

function impactSection(node: GraphNode, radius: BlastRadius): string {
  const title = `Impact of changing ${formatNode(node)}`;
  if (radius.dependents.length === 0) return `${title}\n  (nothing in the project depends on it)`;
  const byDepth = radius.dependents.map(
    (d) => `  ${d.depth === 1 ? "direct" : `${d.depth} hops`} (${d.relation}) ${formatNode(d.node)}`,
  );
  const files = radius.files.map((file) => `  ${file}`);
  return [
    `${title}: ${count(radius.dependents.length, "dependent")} in ${count(radius.files.length, "file")}${radius.truncated ? " (truncated)" : ""}`,
    ...byDepth,
    "Files to review:",
    ...files,
  ].join("\n");
}

function formatNeighbor(n: Neighbor): string {
  const arrow = n.direction === "out" ? `${n.relation} →` : `← ${n.relation}`;
  return `${arrow} ${formatNode(n.node)}`;
}

// How many external-library neighbours to spell out before collapsing the rest
// into a count, so a heavily-importing file (e.g. a UI screen with 50+ imports)
// doesn't bury its handful of project-code neighbours.
const MAX_EXTERNAL_NEIGHBORS = 15;

/**
 * Neighbours of a node, split into the project's own code and external
 * libraries. The project group comes first and is never truncated; external
 * dependencies follow and are capped, since for a file they're mostly a long
 * list of framework imports that would otherwise drown the internal structure.
 */
function neighborSection(node: GraphNode, neighbors: Neighbor[]): string {
  const project = neighbors.filter((n) => !n.node.external);
  const external = neighbors.filter((n) => n.node.external);

  const blocks = [
    section(`Neighbors of ${formatNode(node)} — project code`, project.map(formatNeighbor)),
  ];

  const shown = external.slice(0, MAX_EXTERNAL_NEIGHBORS).map(formatNeighbor);
  if (external.length > MAX_EXTERNAL_NEIGHBORS) {
    shown.push(`…and ${external.length - MAX_EXTERNAL_NEIGHBORS} more external libraries`);
  }
  blocks.push(section(`External libraries (${external.length})`, shown));

  return blocks.join("\n\n");
}

function formatRanked(r: RankedNode): string {
  return `${formatNode(r.node)}  [${r.degree}]`;
}

function list(title: string, items: string[]): string {
  return section(title, items);
}

function section(title: string, items: string[]): string {
  if (items.length === 0) return `${title}: none.`;
  return `${title}:\n${items.map((i) => `  - ${i}`).join("\n")}`;
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

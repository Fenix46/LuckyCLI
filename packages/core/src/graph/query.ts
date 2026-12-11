/**
 * Pure query helpers over a loaded graph — the read side that lets the agent
 * answer "where is X / who calls Y / what does this project look like" without
 * re-reading source files. Kept separate from the tool wrappers so the graph
 * traversal is unit-testable on its own.
 *
 * The overview distills graphify's report/analyze "god node" idea (most-
 * connected nodes) without the heavy clustering — enough to orient the agent.
 */
import { edgesFrom, edgesTo, getNode } from "./store.js";
import type { Graph, GraphEdge, GraphNode } from "./types.js";

/**
 * Last path-like segment of a module label, splitting on any non-alphanumeric
 * separator so it works across every language's import syntax — Kotlin/Java/C#
 * `a.b.C`, Rust `a::B`, Go `a/b/c`, TS `node:path`. Lets a query for the short
 * name (`ExoPlayer`, `Serialize`) resolve a fully-qualified module node.
 */
function lastSegment(label: string): string {
  const tokens = label.split(/[^A-Za-z0-9_]+/).filter(Boolean);
  return tokens.length > 0 ? tokens[tokens.length - 1]! : label;
}

/**
 * Resolve a free-text query to nodes: exact id, then exact label, then a
 * module's short name (last segment of its fully-qualified label), then file
 * path. The short-name step is what lets `find ExoPlayer` reach a library node
 * whose label is `androidx.media3.exoplayer.ExoPlayer`, in any language.
 */
export function resolveNodes(graph: Graph, query: string): GraphNode[] {
  const byId = getNode(graph, query);
  if (byId) return [byId];
  const needle = query.toLowerCase();
  const byLabel = graph.nodes.filter((n) => n.label.toLowerCase() === needle);
  if (byLabel.length > 0) return byLabel;
  const byShortName = graph.nodes.filter(
    (n) => n.kind === "module" && lastSegment(n.label).toLowerCase() === needle,
  );
  if (byShortName.length > 0) return byShortName;
  return graph.nodes.filter((n) => n.sourceFile === query);
}

/** Default cap on fuzzy suggestions, so a near-miss query stays compact. */
export const MAX_SUGGESTIONS = 10;

/**
 * Best-effort "did you mean" candidates for a query that {@link resolveNodes}
 * couldn't resolve exactly. Case-insensitive substring match on the node label
 * (in either direction, so `loadPlaylist` finds `loadPlaylistFromFile` and vice
 * versa), restricted to declarable code — files and modules are excluded since
 * they have their own resolution paths and would crowd out symbol matches.
 *
 * Ranked so the closest names surface first: exact-prefix, then shortest label
 * (a substring of a short name is a tighter signal than of a long one), then
 * alphabetical for determinism. Capped at {@link MAX_SUGGESTIONS}.
 */
export function suggestNodes(graph: Graph, query: string, limit = MAX_SUGGESTIONS): GraphNode[] {
  const needle = query.toLowerCase().trim();
  if (needle === "") return [];
  const candidates = graph.nodes.filter(
    (n) =>
      n.kind !== "file" &&
      n.kind !== "module" &&
      n.label.toLowerCase().includes(needle),
  );
  candidates.sort((a, b) => {
    const aPrefix = a.label.toLowerCase().startsWith(needle) ? 0 : 1;
    const bPrefix = b.label.toLowerCase().startsWith(needle) ? 0 : 1;
    if (aPrefix !== bPrefix) return aPrefix - bPrefix;
    if (a.label.length !== b.label.length) return a.label.length - b.label.length;
    return a.label.localeCompare(b.label);
  });
  return candidates.slice(0, limit);
}

/** Nodes that call `id` (incoming `calls` edges). */
export function callersOf(graph: Graph, id: string): GraphNode[] {
  return nodesFor(graph, edgesTo(graph, id).filter((e) => e.relation === "calls").map((e) => e.source));
}

/** Nodes `id` calls (outgoing `calls` edges). */
export function calleesOf(graph: Graph, id: string): GraphNode[] {
  return nodesFor(graph, edgesFrom(graph, id).filter((e) => e.relation === "calls").map((e) => e.target));
}

export interface Neighbor {
  node: GraphNode;
  relation: string;
  direction: "out" | "in";
}

/** Every edge touching `id`, as resolved neighbour nodes with direction. */
export function neighborsOf(graph: Graph, id: string): Neighbor[] {
  const out: Neighbor[] = [];
  for (const edge of edgesFrom(graph, id)) {
    const node = getNode(graph, edge.target);
    if (node) out.push({ node, relation: edge.relation, direction: "out" });
  }
  for (const edge of edgesTo(graph, id)) {
    const node = getNode(graph, edge.source);
    if (node) out.push({ node, relation: edge.relation, direction: "in" });
  }
  return out;
}

export interface GraphImpact {
  node: GraphNode;
  neighbors: Neighbor[];
}

/**
 * Resolve a query and return its immediate dependency impact. Results are
 * deterministic and bounded so callers can render them safely in a prompt or
 * terminal without accidentally expanding the whole graph.
 */
export function impactOf(graph: Graph, query: string, limit = 50): GraphImpact[] {
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error("Graph impact limit must be a positive integer.");
  }
  return resolveNodes(graph, query).map((node) => ({
    node,
    neighbors: neighborsOf(graph, node.id)
      .sort(
        (a, b) =>
          a.relation.localeCompare(b.relation) ||
          a.direction.localeCompare(b.direction) ||
          a.node.label.localeCompare(b.node.label),
      )
      .slice(0, limit),
  }));
}

// Relations along which a change propagates to the dependent (source) node.
// "defines" is containment, not dependency, so it is not followed.
const DEPENDENCY_RELATIONS: ReadonlySet<string> = new Set([
  "calls",
  "uses",
  "references",
  "extends",
  "implements",
  "imports",
]);

export interface Dependent {
  node: GraphNode;
  /** Hops from the changed node: 1 = direct dependent. */
  depth: number;
  /** Relation of the edge that reached this node. */
  relation: string;
}

export interface BlastRadius {
  /** Project-code nodes that transitively depend on the root, nearest first. */
  dependents: Dependent[];
  /** Distinct project files containing a dependent, in first-reached order. */
  files: string[];
  /** True when `limit` cut the traversal short. */
  truncated: boolean;
}

/**
 * Everything that transitively depends on `id`: breadth-first over incoming
 * dependency edges (calls, imports, extends, …), up to `maxDepth` hops and
 * `limit` nodes. External library nodes are never dependents. This is the
 * "what could break if I change this" view for refactors.
 */
export function blastRadius(
  graph: Graph,
  id: string,
  options: { maxDepth?: number; limit?: number } = {},
): BlastRadius {
  const maxDepth = options.maxDepth ?? 3;
  const limit = options.limit ?? 60;
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (!DEPENDENCY_RELATIONS.has(edge.relation)) continue;
    const list = incoming.get(edge.target);
    if (list) list.push(edge);
    else incoming.set(edge.target, [edge]);
  }

  const seen = new Set<string>([id]);
  const dependents: Dependent[] = [];
  const files: string[] = [];
  let frontier = [id];
  let truncated = false;
  for (let depth = 1; depth <= maxDepth && frontier.length > 0 && !truncated; depth++) {
    const next: string[] = [];
    for (const target of frontier) {
      for (const edge of incoming.get(target) ?? []) {
        if (seen.has(edge.source)) continue;
        const node = getNode(graph, edge.source);
        if (!node || node.external) continue;
        seen.add(edge.source);
        if (dependents.length >= limit) {
          truncated = true;
          break;
        }
        dependents.push({ node, depth, relation: edge.relation });
        if (!files.includes(node.sourceFile)) files.push(node.sourceFile);
        next.push(edge.source);
      }
      if (truncated) break;
    }
    frontier = next;
  }
  return { dependents, files, truncated };
}

/** Total degree (edges where the node is an endpoint) for every node. */
function degrees(graph: Graph): Map<string, number> {
  const degree = new Map<string, number>();
  for (const edge of graph.edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  return degree;
}

export interface RankedNode {
  node: GraphNode;
  degree: number;
}

/** The most-connected non-file, non-module nodes ("god nodes"). */
export function godNodes(graph: Graph, limit = 10): RankedNode[] {
  const degree = degrees(graph);
  return graph.nodes
    .filter((n) => n.kind !== "file" && n.kind !== "module")
    .map((node) => ({ node, degree: degree.get(node.id) ?? 0 }))
    .filter((r) => r.degree > 0)
    .sort((a, b) => b.degree - a.degree || a.node.label.localeCompare(b.node.label))
    .slice(0, limit);
}

/** The most-imported modules (incoming `imports` edges). */
export function topModules(graph: Graph, limit = 10): RankedNode[] {
  const counts = new Map<string, number>();
  for (const edge of graph.edges) {
    if (edge.relation === "imports") counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
  }
  return graph.nodes
    .filter((n) => n.kind === "module")
    .map((node) => ({ node, degree: counts.get(node.id) ?? 0 }))
    .filter((r) => r.degree > 0)
    .sort((a, b) => b.degree - a.degree || a.node.label.localeCompare(b.node.label))
    .slice(0, limit);
}

export interface GraphOverview {
  fileCount: number;
  nodeCount: number;
  edgeCount: number;
  /** Nodes that are the project's own code (everything not flagged external). */
  internalNodeCount: number;
  /** External dependency nodes (libraries reached via imports). */
  externalNodeCount: number;
  kindCounts: Record<string, number>;
  godNodes: RankedNode[];
  topModules: RankedNode[];
}

/** A compact, structured summary of the whole graph. */
export function summarize(graph: Graph, limit = 10): GraphOverview {
  const kindCounts: Record<string, number> = {};
  let externalNodeCount = 0;
  for (const node of graph.nodes) {
    // Count kinds over the project's own code only, so the breakdown describes
    // the codebase rather than the libraries it imports.
    if (node.external) {
      externalNodeCount += 1;
      continue;
    }
    kindCounts[node.kind] = (kindCounts[node.kind] ?? 0) + 1;
  }
  return {
    fileCount: graph.meta.fileCount,
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    internalNodeCount: graph.nodes.length - externalNodeCount,
    externalNodeCount,
    kindCounts,
    godNodes: godNodes(graph, limit),
    topModules: topModules(graph, limit),
  };
}

/**
 * Compact, Aider-style repository map of the most central non-test files and
 * their exported symbols + signatures, bounded to `maxChars`. Gives an agent
 * instant architectural orientation in one call.
 */
export function renderRepoMap(graph: Graph, maxChars = 2_400): string {
  const incomingImports = new Map<string, number>();
  const symDegree = degrees(graph);
  for (const edge of graph.edges) {
    if (edge.relation === "imports") {
      incomingImports.set(edge.target, (incomingImports.get(edge.target) ?? 0) + 1);
    }
  }

  const symbolsByFile = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    if (node.external || node.kind === "file" || node.kind === "module") continue;
    const list = symbolsByFile.get(node.sourceFile) ?? [];
    list.push(node);
    symbolsByFile.set(node.sourceFile, list);
  }

  const isTestFile = (p: string) => /\.(test|spec)\.[a-z]+$/i.test(p) || p.includes("__tests__/");

  const rankedFiles = graph.nodes
    .filter((n) => n.kind === "file" && !n.external && !isTestFile(n.sourceFile))
    .map((file) => {
      const syms = symbolsByFile.get(file.sourceFile) ?? [];
      const importsScore = (incomingImports.get(file.id) ?? 0) * 3;
      const degScore = syms.reduce((s, n) => s + (symDegree.get(n.id) ?? 0), 0);
      return { file, syms, score: importsScore + degScore };
    })
    .filter((f) => f.syms.length > 0 && f.score > 0)
    .sort((a, b) => b.score - a.score || a.file.sourceFile.localeCompare(b.file.sourceFile));

  if (rankedFiles.length === 0) return "";

  const lines: string[] = [];
  let used = 0;

  for (const { file, syms } of rankedFiles) {
    const exported = syms.filter((s) => s.exported);
    const chosen = (exported.length > 0 ? exported : syms)
      .filter((s) => s.kind !== "method")
      .sort((a, b) => (symDegree.get(b.id) ?? 0) - (symDegree.get(a.id) ?? 0))
      .slice(0, 6);
    if (chosen.length === 0) continue;

    const blockLines = [file.sourceFile];
    for (const sym of chosen) {
      const sig = sym.signature ? sym.signature : "";
      blockLines.push(`  ${sym.kind} ${sym.label}${sig}`);
    }
    const block = blockLines.join("\n");
    if (used + block.length + 1 > maxChars) {
      if (lines.length > 0) break;
    }
    lines.push(block);
    used += block.length + 1;
  }

  return lines.join("\n");
}

function nodesFor(graph: Graph, ids: string[]): GraphNode[] {
  const out: GraphNode[] = [];
  for (const id of ids) {
    const node = getNode(graph, id);
    if (node) out.push(node);
  }
  return out;
}

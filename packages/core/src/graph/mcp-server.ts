/**
 * Standalone MCP stdio server for the LuckyCLI Knowledge Graph (`lucky graph mcp`).
 *
 * Allows any MCP-compatible coding agent (Claude Code, Cursor, Zed, Windsurf,
 * or LuckyCLI itself) to query the local tree-sitter knowledge graph, inspect
 * blast-radius impact, and pull a compact Repo Map at zero LLM API cost.
 */
import { resolve } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { CORE_VERSION } from "../version.js";
import { buildAndSaveGraph } from "./build.js";
import { renderRepoMap } from "./query.js";
import { refreshGraph } from "./refresh.js";
import { tryLoadGraph } from "./store.js";
import { graphOverviewTool, graphQueryTool } from "../tools/builtin/graph.js";

async function ensureFreshGraph(cwd: string) {
  const existing = await tryLoadGraph(cwd);
  if (!existing) {
    const built = await buildAndSaveGraph(cwd);
    return built.graph;
  }
  await refreshGraph(cwd).catch(() => undefined);
  return (await tryLoadGraph(cwd)) ?? existing;
}

/** Create a configured MCP Server instance exposing LuckyCLI's graph tools. */
export function createGraphMcpServer(cwd: string): Server {
  const root = resolve(cwd);
  const server = new Server(
    { name: "lucky-graph", version: CORE_VERSION },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "graph_overview",
        description:
          "Summarize the project's tree-sitter knowledge graph: file/symbol counts, most connected symbols, external dependencies, and a compact repo map of top files and exported signatures.",
        inputSchema: {
          type: "object",
          properties: {
            limit: { type: "number", description: "Max god nodes / modules to list (default 10)." },
          },
        },
      },
      {
        name: "graph_query",
        description:
          "Query the project knowledge graph for a symbol, module, or file path. Supports relations: find, callers, callees, neighbors, file, impact (transitive blast radius).",
        inputSchema: {
          type: "object",
          required: ["query"],
          properties: {
            query: { type: "string", description: "Symbol name, module name, or repo-relative file path." },
            relation: {
              type: "string",
              enum: ["find", "callers", "callees", "neighbors", "file", "impact"],
              description: "Relation to return (default 'find').",
            },
          },
        },
      },
      {
        name: "graph_repo_map",
        description:
          "Return a compact, ranked repository map of the most central source files and their exported symbols/signatures.",
        inputSchema: {
          type: "object",
          properties: {
            maxChars: { type: "number", description: "Character budget for the map (default 2400)." },
          },
        },
      },
      {
        name: "graph_rebuild",
        description: "Force a full rebuild of the local tree-sitter knowledge graph.",
        inputSchema: { type: "object", properties: {} },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: rawArgs } = request.params;
    const args = (rawArgs ?? {}) as Record<string, unknown>;

    if (name === "graph_rebuild") {
      const summary = await buildAndSaveGraph(root);
      return {
        content: [
          {
            type: "text",
            text: `Rebuilt graph for ${root}: ${summary.nodeCount} nodes, ${summary.edgeCount} edges from ${summary.fileCount} files.`,
          },
        ],
      };
    }

    const graph = await ensureFreshGraph(root);

    if (name === "graph_repo_map") {
      const maxChars = typeof args.maxChars === "number" && args.maxChars > 0 ? args.maxChars : 2_400;
      const map = renderRepoMap(graph, maxChars);
      return {
        content: [{ type: "text", text: map || "Graph contains no ranked project symbols yet." }],
      };
    }

    if (name === "graph_overview") {
      const limit = typeof args.limit === "number" ? args.limit : undefined;
      const res = await graphOverviewTool.execute(
        limit !== undefined ? { limit } : {},
        { cwd: root },
      );
      return {
        content: [{ type: "text", text: res.content }],
        ...(res.isError ? { isError: true } : {}),
      };
    }

    if (name === "graph_query") {
      const query = typeof args.query === "string" ? args.query : "";
      const relation = typeof args.relation === "string" ? args.relation : undefined;
      if (!query) {
        return { content: [{ type: "text", text: "Missing required parameter: query" }], isError: true };
      }
      const res = await graphQueryTool.execute(
        {
          query,
          ...(relation
            ? { relation: relation as "find" | "callers" | "callees" | "neighbors" | "file" | "impact" }
            : {}),
        },
        { cwd: root },
      );
      return {
        content: [{ type: "text", text: res.content }],
        ...(res.isError ? { isError: true } : {}),
      };
    }

    return {
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
      isError: true,
    };
  });

  return server;
}

/** Run the Knowledge Graph MCP server over stdio until the client disconnects. */
export async function startGraphMcpServer(cwd: string): Promise<void> {
  const server = createGraphMcpServer(cwd);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

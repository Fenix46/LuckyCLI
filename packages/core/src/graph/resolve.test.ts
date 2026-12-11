import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildGraph } from "./build.js";
import { blastRadius, renderRepoMap, resolveNodes } from "./query.js";

describe("graph v2 import-aware, monorepo, and OOP resolution", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lucky-graph-v2-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("connects monorepo workspace imports, barrel re-exports, new Class(), extends, and disambiguates duplicate names", async () => {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name: "mono", workspaces: ["packages/*"] }),
    );
    await mkdir(join(root, "packages", "core", "src"), { recursive: true });
    await mkdir(join(root, "packages", "cli", "src"), { recursive: true });

    await writeFile(
      join(root, "packages", "core", "package.json"),
      JSON.stringify({ name: "@mono/core" }),
    );
    await writeFile(
      join(root, "packages", "core", "src", "base.ts"),
      `export interface Runner { run(): void; }\nexport class BaseEngine {}\nexport function parse(input: string): number { return input.length; }\n`,
    );
    await writeFile(
      join(root, "packages", "core", "src", "other.ts"),
      `export function parse(x: number): string { return String(x); }\n`,
    );
    await writeFile(
      join(root, "packages", "core", "src", "agent.ts"),
      `import { BaseEngine, type Runner } from "./base.js";\nexport class Agent extends BaseEngine implements Runner {\n  run(): void {}\n}\n`,
    );
    await writeFile(
      join(root, "packages", "core", "src", "index.ts"),
      `export { Agent } from "./agent.js";\nexport { parse } from "./base.js";\n`,
    );
    await writeFile(
      join(root, "packages", "cli", "src", "main.ts"),
      `import { Agent, parse } from "@mono/core";\nexport function start(): number {\n  const a = new Agent();\n  a.run();\n  return parse("hi");\n}\n`,
    );

    const { graph } = await buildGraph(root);

    // @mono/core must resolve to packages/core/src/index.ts, not an external stub.
    expect(graph.nodes.find((n) => n.label === "@mono/core")).toBeUndefined();

    // Agent extends BaseEngine and implements Runner.
    const agent = resolveNodes(graph, "Agent").find((n) => n.kind === "class")!;
    const baseEngine = resolveNodes(graph, "BaseEngine").find((n) => n.kind === "class")!;
    const runner = resolveNodes(graph, "Runner").find((n) => n.kind === "interface")!;
    expect(graph.edges.some((e) => e.source === agent.id && e.target === baseEngine.id && e.relation === "extends")).toBe(true);
    expect(graph.edges.some((e) => e.source === agent.id && e.target === runner.id && e.relation === "implements")).toBe(true);

    // `new Agent()` in cli/src/main.ts creates a `uses` edge to core/src/agent.ts::Agent across the workspace + barrel re-export!
    const startFn = resolveNodes(graph, "start").find((n) => n.kind === "function")!;
    expect(graph.edges.some((e) => e.source === startFn.id && e.target === agent.id && e.relation === "uses")).toBe(true);

    // `parse("hi")` in main.ts resolves specifically to base.ts::parse (via index.ts re-export) despite other.ts also defining parse()!
    const baseParse = graph.nodes.find((n) => n.label === "parse" && n.sourceFile === "packages/core/src/base.ts")!;
    expect(graph.edges.some((e) => e.source === startFn.id && e.target === baseParse.id && e.relation === "calls")).toBe(true);

    // Blast radius of Agent now includes packages/cli/src/main.ts!
    const radius = blastRadius(graph, agent.id);
    expect(radius.files).toContain("packages/cli/src/main.ts");

    // RepoMap renders compact signatures of top project files.
    const map = renderRepoMap(graph, 2_000);
    expect(map).toContain("packages/core/src/agent.ts");
    expect(map).toContain("class Agent");
  });
});

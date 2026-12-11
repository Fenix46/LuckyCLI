/**
 * Whole-graph cross-file resolution: monorepo workspaces, tsconfig path
 * aliases, barrel re-exports, import-aware call resolution, and OOP/type
 * references (`extends`, `implements`, `uses`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CallCandidate,
  type Graph,
  type GraphNode,
  type ImportBinding,
  type NodeKind,
  type ReExport,
  type TypeReference,
  makeNodeId,
} from "./types.js";

const IMPORT_RESOLUTION_EXTS = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  "/index.ts",
  "/index.tsx",
  "/index.js",
  "/index.jsx",
  "/__init__.py",
];

export interface ProjectAliases {
  /** Workspace package name -> repo-relative source root or entry file (e.g. `@luckycli/core` -> `packages/core/src/index.ts`). */
  workspaces: Map<string, { entry: string; srcDir: string }>;
  /** tsconfig.json path prefix aliases (e.g. `@/` -> `src/`). */
  tsPaths: Array<{ prefix: string; targetPrefix: string }>;
  /** Go module prefix from `go.mod` (e.g. `github.com/org/repo`). */
  goModule?: string;
}

export function emptyProjectAliases(): ProjectAliases {
  return { workspaces: new Map(), tsPaths: [] };
}

/**
 * Best-effort discovery of monorepo workspace packages, tsconfig path aliases,
 * and `go.mod` module prefix so intra-repo non-relative imports resolve to real
 * project files instead of external stubs.
 */
export function discoverProjectAliases(root: string): ProjectAliases {
  const aliases = emptyProjectAliases();

  // 1. npm/pnpm/yarn workspaces from root package.json.
  const rootPkgPath = join(root, "package.json");
  if (existsSync(rootPkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(rootPkgPath, "utf8")) as {
        workspaces?: string[] | { packages?: string[] };
      };
      const patterns = Array.isArray(pkg.workspaces)
        ? pkg.workspaces
        : Array.isArray(pkg.workspaces?.packages)
          ? pkg.workspaces.packages
          : [];
      for (const pattern of patterns) {
        const clean = pattern.replace(/\\/g, "/").replace(/\/+$/, "");
        if (clean.endsWith("/*")) {
          const parentRel = clean.slice(0, -2);
          const parentAbs = join(root, parentRel);
          if (!existsSync(parentAbs)) continue;
          for (const entry of readdirSync(parentAbs, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            registerWorkspaceDir(root, `${parentRel}/${entry.name}`, aliases);
          }
        } else if (!clean.includes("*")) {
          registerWorkspaceDir(root, clean, aliases);
        }
      }
    } catch {
      // ignore malformed package.json
    }
  }

  // 2. tsconfig.json compilerOptions.paths.
  const tsconfigPath = join(root, "tsconfig.json");
  if (existsSync(tsconfigPath)) {
    try {
      const stripped = readFileSync(tsconfigPath, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      const parsed = JSON.parse(stripped) as {
        compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
      };
      const baseUrl = (parsed.compilerOptions?.baseUrl ?? "").replace(/^\.\//, "").replace(/\/+$/, "");
      const paths = parsed.compilerOptions?.paths ?? {};
      for (const [pattern, targets] of Object.entries(paths)) {
        const first = targets[0];
        if (!first || !pattern.endsWith("*") || !first.endsWith("*")) continue;
        const prefix = pattern.slice(0, -1);
        const rawTarget = first.slice(0, -1).replace(/^\.\//, "");
        const targetPrefix = baseUrl ? `${baseUrl}/${rawTarget}` : rawTarget;
        aliases.tsPaths.push({ prefix, targetPrefix });
      }
    } catch {
      // ignore malformed/JSONC tsconfig
    }
  }

  // 3. go.mod module prefix.
  const goModPath = join(root, "go.mod");
  if (existsSync(goModPath)) {
    try {
      const text = readFileSync(goModPath, "utf8");
      const match = /^\s*module\s+(\S+)/m.exec(text);
      if (match?.[1]) aliases.goModule = match[1].trim();
    } catch {
      // ignore
    }
  }

  return aliases;
}

function registerWorkspaceDir(root: string, relDir: string, aliases: ProjectAliases): void {
  const pkgPath = join(root, relDir, "package.json");
  if (!existsSync(pkgPath)) return;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string };
    if (!pkg.name) return;
    const srcDir = `${relDir}/src`;
    const candidates = [
      `${srcDir}/index.ts`,
      `${srcDir}/index.tsx`,
      `${srcDir}/index.js`,
      `${relDir}/index.ts`,
      `${relDir}/index.js`,
    ];
    const entry = candidates.find((c) => existsSync(join(root, c))) ?? `${srcDir}/index.ts`;
    aliases.workspaces.set(pkg.name, { entry, srcDir });
  } catch {
    // ignore
  }
}

function resolveRelative(fromDir: string, spec: string): string {
  const parts = fromDir === "" ? [] : fromDir.split("/");
  for (const seg of spec.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function tryFileMatch(base: string, fileIdByPath: Map<string, string>): string | undefined {
  const stripped = base.replace(/\.(?:m|c)?js$/, "");
  for (const ext of IMPORT_RESOLUTION_EXTS) {
    const hit = fileIdByPath.get(stripped + ext);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * Resolve an import specifier written inside `fromFile` to an internal `file`
 * node id, supporting relative paths, Python dot-relative paths, monorepo
 * workspace packages, tsconfig path aliases, and Go module prefixes.
 */
export function resolveSpecifierToFileId(
  fromFile: string,
  spec: string,
  fileIdByPath: Map<string, string>,
  aliases: ProjectAliases,
): string | undefined {
  const fromDir = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";

  // 1. Relative JS/TS/POSIX import (`./x`, `../y`).
  if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") {
    return tryFileMatch(resolveRelative(fromDir, spec), fileIdByPath);
  }

  // 2. Python relative dot-import (`.foo`, `..bar.baz`).
  if (spec.startsWith(".")) {
    let dots = 0;
    while (dots < spec.length && spec[dots] === ".") dots++;
    const rest = spec.slice(dots).replace(/\./g, "/");
    const ups = dots > 1 ? "../".repeat(dots - 1) : "./";
    return tryFileMatch(resolveRelative(fromDir, `${ups}${rest}`), fileIdByPath);
  }

  // 3. Monorepo workspace package (`@luckycli/core` or `@luckycli/core/subpath`).
  for (const [pkgName, info] of aliases.workspaces) {
    if (spec === pkgName) {
      return fileIdByPath.get(info.entry);
    }
    if (spec.startsWith(`${pkgName}/`)) {
      const sub = spec.slice(pkgName.length + 1);
      return tryFileMatch(`${info.srcDir}/${sub}`, fileIdByPath);
    }
  }

  // 4. tsconfig path aliases (`@/foo` -> `src/foo`).
  for (const { prefix, targetPrefix } of aliases.tsPaths) {
    if (spec.startsWith(prefix)) {
      const rest = spec.slice(prefix.length);
      const hit = tryFileMatch(`${targetPrefix}${rest}`, fileIdByPath);
      if (hit) return hit;
    }
  }

  // 5. Go intra-repo module import (`github.com/org/repo/internal/foo`).
  if (aliases.goModule && spec.startsWith(`${aliases.goModule}/`)) {
    const pkgDir = spec.slice(aliases.goModule.length + 1);
    for (const [path, id] of fileIdByPath) {
      if (path.startsWith(`${pkgDir}/`) && path.endsWith(".go") && !path.slice(pkgDir.length + 1).includes("/")) {
        return id;
      }
    }
  }

  return undefined;
}

/**
 * Rewrite internal `imports` edges (relative, workspace, tsconfig alias, Go
 * module) from throwaway `module` stubs to real `file` nodes, dropping stubs
 * that are no longer referenced.
 */
export function resolveInternalImportsWithAliases(
  graph: Graph,
  aliases: ProjectAliases = emptyProjectAliases(),
): void {
  const fileIdByPath = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.kind === "file") fileIdByPath.set(node.sourceFile, node.id);
  }
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  const retargetedStubs = new Set<string>();
  const stillReferenced = new Set<string>();

  for (const edge of graph.edges) {
    if (edge.relation !== "imports") continue;
    const moduleNode = nodeById.get(edge.target);
    const fileNode = nodeById.get(edge.source);
    if (!moduleNode || moduleNode.kind !== "module" || !fileNode) continue;

    const targetFileId = resolveSpecifierToFileId(
      fileNode.sourceFile,
      moduleNode.label,
      fileIdByPath,
      aliases,
    );

    if (targetFileId) {
      edge.target = targetFileId;
      retargetedStubs.add(moduleNode.id);
    } else {
      stillReferenced.add(edge.target);
    }
  }

  // Deduplicate edges that may have converged onto the same file target.
  const seen = new Set<string>();
  graph.edges = graph.edges.filter((e) => {
    const key = `${e.source}->${e.target}:${e.relation}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const toDrop = new Set([...retargetedStubs].filter((id) => !stillReferenced.has(id)));
  if (toDrop.size > 0) {
    graph.nodes = graph.nodes.filter((n) => !toDrop.has(n.id));
  }
}

function endsWithSegment(id: string, suffix: string): boolean {
  if (!id.endsWith(suffix)) return false;
  const boundary = id.length - suffix.length;
  return boundary === 0 || id[boundary - 1] === "_";
}

export interface CrossFileResolutionInput {
  callCandidates: readonly CallCandidate[];
  importBindings: readonly ImportBinding[];
  reExports: readonly ReExport[];
  typeRefs: readonly TypeReference[];
  aliases?: ProjectAliases;
}

/**
 * Resolve cross-file calls and type/OOP references (`extends`, `implements`,
 * `uses`) with import-aware precision first, following barrel re-export chains,
 * and falling back to unambiguous name matching when no import binding exists.
 */
export function resolveCrossFileSymbols(
  graph: Graph,
  input: CrossFileResolutionInput,
): void {
  const { callCandidates, importBindings, reExports, typeRefs } = input;
  const aliases = input.aliases ?? emptyProjectAliases();
  if (callCandidates.length === 0 && typeRefs.length === 0) return;

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const fileIdByPath = new Map<string, string>();
  const fileIdBySourceFile = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.kind === "file") {
      fileIdByPath.set(node.sourceFile, node.id);
      fileIdBySourceFile.set(node.sourceFile, node.id);
    }
  }

  // Index symbols defined in each file by label (for import-aware lookup).
  const symbolsInFile = new Map<string, Map<string, GraphNode[]>>();
  for (const node of graph.nodes) {
    if (node.kind === "file" || node.kind === "module") continue;
    const fid = fileIdBySourceFile.get(node.sourceFile);
    if (!fid) continue;
    let byLabel = symbolsInFile.get(fid);
    if (!byLabel) {
      byLabel = new Map();
      symbolsInFile.set(fid, byLabel);
    }
    const list = byLabel.get(node.label);
    if (list) list.push(node);
    else byLabel.set(node.label, [node]);
  }

  // Resolve re-exports per fileId -> list of { targetFileId, exportedName, originalName }.
  const reExportsByFile = new Map<
    string,
    Array<{ targetFileId: string; exportedName: string; originalName: string }>
  >();
  for (const re of reExports) {
    const fileNode = nodeById.get(re.fileId);
    if (!fileNode) continue;
    const targetFileId = resolveSpecifierToFileId(
      fileNode.sourceFile,
      re.specifier,
      fileIdByPath,
      aliases,
    );
    if (!targetFileId) continue;
    const list = reExportsByFile.get(re.fileId) ?? [];
    list.push({ targetFileId, exportedName: re.exportedName, originalName: re.originalName });
    reExportsByFile.set(re.fileId, list);
  }

  /** Follow direct declarations + up to 5 hops of barrel re-exports. */
  function findSymbolInFile(
    fileId: string,
    symbolName: string,
    kinds?: ReadonlySet<NodeKind>,
    depth = 0,
    visited = new Set<string>(),
  ): GraphNode | undefined {
    if (depth > 5 || visited.has(fileId)) return undefined;
    visited.add(fileId);

    const local = symbolsInFile.get(fileId)?.get(symbolName);
    if (local && local.length > 0) {
      const filtered = kinds ? local.filter((n) => kinds.has(n.kind)) : local;
      if (filtered.length > 0) return filtered[0];
    }

    const res = reExportsByFile.get(fileId);
    if (!res) return undefined;
    for (const re of res) {
      if (re.exportedName === symbolName) {
        const hit = findSymbolInFile(re.targetFileId, re.originalName, kinds, depth + 1, visited);
        if (hit) return hit;
      } else if (re.exportedName === "*") {
        const hit = findSymbolInFile(re.targetFileId, symbolName, kinds, depth + 1, visited);
        if (hit) return hit;
      }
    }
    return undefined;
  }

  // Index import bindings per fileId -> localName -> { targetFileId, importedName }.
  const bindingsByFile = new Map<
    string,
    Map<string, { targetFileId: string; importedName: string }>
  >();
  for (const b of importBindings) {
    const fileNode = nodeById.get(b.fileId);
    if (!fileNode) continue;
    const targetFileId = resolveSpecifierToFileId(
      fileNode.sourceFile,
      b.specifier,
      fileIdByPath,
      aliases,
    );
    if (!targetFileId) continue;
    let map = bindingsByFile.get(b.fileId);
    if (!map) {
      map = new Map();
      bindingsByFile.set(b.fileId, map);
    }
    map.set(b.localName, { targetFileId, importedName: b.importedName });
  }

  const CALLABLE_KINDS: ReadonlySet<NodeKind> = new Set(["function", "method", "class"]);
  const TYPE_KINDS: ReadonlySet<NodeKind> = new Set(["class", "interface", "type", "enum"]);

  // Global fallback tables.
  const callablesByName = new Map<string, GraphNode[]>();
  const typesByName = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    if (CALLABLE_KINDS.has(node.kind)) {
      const bucket = callablesByName.get(node.label);
      if (bucket) bucket.push(node);
      else callablesByName.set(node.label, [node]);
    }
    if (TYPE_KINDS.has(node.kind)) {
      const bucket = typesByName.get(node.label);
      if (bucket) bucket.push(node);
      else typesByName.set(node.label, [node]);
    }
  }

  const seenEdges = new Set<string>(
    graph.edges.map((e) => `${e.source}->${e.target}:${e.relation}`),
  );
  function pushEdge(
    source: string,
    target: string,
    relation: string,
    confidence: "EXTRACTED" | "INFERRED" | "AMBIGUOUS",
  ): void {
    if (source === target) return;
    const key = `${source}->${target}:${relation}`;
    if (seenEdges.has(key)) return;
    seenEdges.add(key);
    graph.edges.push({ source, target, relation, confidence });
  }

  // 1. Resolve call candidates (import-aware first, fallback second).
  for (const candidate of callCandidates) {
    const caller = nodeById.get(candidate.callerId);
    if (!caller) continue;
    const callerFileId = fileIdBySourceFile.get(caller.sourceFile);
    const fileBindings = callerFileId ? bindingsByFile.get(callerFileId) : undefined;

    // Tier 1a: direct named import of calleeName (`import { parse } from "./parser"` -> `parse()`).
    if (!candidate.receiverHint && fileBindings) {
      const binding = fileBindings.get(candidate.calleeName);
      if (binding && binding.importedName !== "*") {
        const hit = findSymbolInFile(binding.targetFileId, binding.importedName, CALLABLE_KINDS);
        if (hit) {
          pushEdge(caller.id, hit.id, "calls", "INFERRED");
          continue;
        }
      }
    }

    // Tier 1b: namespace or class import of receiverHint (`import * as ns from "./x"` -> `ns.foo()`).
    if (candidate.receiverHint && fileBindings) {
      const binding = fileBindings.get(candidate.receiverHint);
      if (binding) {
        const lookupName = binding.importedName === "*" ? candidate.calleeName : candidate.calleeName;
        const hit = findSymbolInFile(binding.targetFileId, lookupName, CALLABLE_KINDS);
        if (hit) {
          pushEdge(caller.id, hit.id, "calls", "INFERRED");
          continue;
        }
      }
    }

    // Tier 2: global fallback (receiverHint suffix or unique global callable).
    const sameName = callablesByName.get(candidate.calleeName);
    if (!sameName || sameName.length === 0) continue;
    let target: GraphNode | undefined;
    if (candidate.receiverHint) {
      const hintSuffix = makeNodeId(`${candidate.receiverHint}_${candidate.calleeName}`);
      const hinted = sameName.filter((n) => endsWithSegment(n.id, hintSuffix));
      if (hinted.length === 1) target = hinted[0];
    }
    if (!target && sameName.length === 1) {
      target = sameName[0];
    }
    if (target) {
      pushEdge(caller.id, target.id, "calls", "AMBIGUOUS");
    }
  }

  // 2. Resolve type/OOP references (`extends`, `implements`, `uses` e.g. `new Agent()`).
  for (const ref of typeRefs) {
    const src = nodeById.get(ref.sourceId);
    if (!src) continue;
    const srcFileId = fileIdBySourceFile.get(src.sourceFile);

    // Same-file type declaration first.
    let target = srcFileId
      ? findSymbolInFile(srcFileId, ref.targetName, TYPE_KINDS)
      : undefined;
    let confidence: "EXTRACTED" | "INFERRED" = "EXTRACTED";

    // Import-aware lookup.
    if (!target && srcFileId) {
      const binding = bindingsByFile.get(srcFileId)?.get(ref.targetName);
      if (binding && binding.importedName !== "*") {
        target = findSymbolInFile(binding.targetFileId, binding.importedName, TYPE_KINDS);
      }
    }

    // Unambiguous global fallback.
    if (!target) {
      const globalMatches = typesByName.get(ref.targetName);
      if (globalMatches?.length === 1) {
        target = globalMatches[0];
        confidence = "INFERRED";
      }
    }

    if (target) {
      pushEdge(src.id, target.id, ref.relation, confidence);
    }
  }
}

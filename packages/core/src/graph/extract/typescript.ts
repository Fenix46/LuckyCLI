/**
 * TypeScript / JavaScript / TSX extractor.
 *
 * Emits:
 *   - `file` node per source file,
 *   - `function` / `class` / `method` / `interface` / `type` / `enum` nodes
 *     with compact `signature` and `exported` metadata,
 *   - `module` nodes + `imports` edges for imports AND barrel re-exports,
 *   - `defines` edges (file→symbol, class→method) — EXTRACTED,
 *   - `calls` edges (local INFERRED + cross-file `callCandidates`),
 *   - `importBindings`, `reExports`, and `typeRefs` (`extends`, `implements`,
 *     `new ClassName()` → `uses`) for import-aware whole-graph resolution.
 */
import { basename } from "node:path";
import type { Node } from "web-tree-sitter";
import {
  type CallCandidate,
  type Extraction,
  type GraphEdge,
  type GraphNode,
  type ImportBinding,
  type ReExport,
  type TypeReference,
  makeNodeId,
} from "../types.js";
import type { Extractor, ExtractorContext } from "./types.js";
import { lineLabel } from "./types.js";

function fileId(path: string): string {
  return makeNodeId(path);
}
function symbolId(path: string, qualifiedName: string): string {
  return makeNodeId(`${path}::${qualifiedName}`);
}
function moduleId(specifier: string): string {
  return makeNodeId(`module::${specifier}`);
}

/** The module specifier of an import_statement or re-export, sans quotes. */
function moduleSpecifier(node: Node): string | undefined {
  const source = node.childForFieldName("source");
  if (!source) return undefined;
  const fragment = source.namedChildren.find((c) => c?.type === "string_fragment");
  const raw = (fragment ?? source).text;
  return raw.replace(/^['"`]|['"`]$/g, "") || undefined;
}

/** Is this declarator's value an (arrow) function? */
function declaratorIsCallable(declarator: Node): boolean {
  const value = declarator.childForFieldName("value");
  return value?.type === "arrow_function" || value?.type === "function_expression";
}

/** Parameter name -> declared type, e.g. `(r: Rect)` -> r: Rect. */
function paramTypes(fnNode: Node | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const params = fnNode?.childForFieldName("parameters");
  for (const decl of params?.namedChildren ?? []) {
    if (decl?.type !== "required_parameter" && decl?.type !== "optional_parameter") continue;
    const pattern = decl.childForFieldName("pattern");
    const type = decl.childForFieldName("type")?.namedChildren[0]?.text;
    if (pattern?.type === "identifier" && type) out.set(pattern.text, type);
  }
  return out;
}

/** Collapse whitespace and cap a compact one-line signature. */
function compactSig(raw: string, max = 100): string {
  const flat = raw.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Build `(a: T, b?: U): R` for a function/method/arrow node. */
function fnSignature(node: Node | null | undefined): string | undefined {
  if (!node) return undefined;
  const params = node.childForFieldName("parameters")?.text;
  if (!params) return undefined;
  const ret = node.childForFieldName("return_type")?.text ?? "";
  return compactSig(`${params}${ret}`);
}

/** Extract bare identifier from a type/expression node (strips generics `Foo<T>` -> `Foo`). */
function bareTypeName(node: Node | null | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "identifier" || node.type === "type_identifier") return node.text;
  if (node.type === "generic_type") {
    return bareTypeName(node.childForFieldName("name") ?? node.namedChildren[0]);
  }
  if (node.type === "expression_with_type_arguments") {
    return bareTypeName(node.namedChildren[0]);
  }
  return undefined;
}

function isExported(node: Node): boolean {
  let cur: Node | null = node.parent;
  while (cur) {
    if (cur.type === "export_statement") return true;
    if (cur.type === "lexical_declaration" || cur.type === "variable_declaration") {
      cur = cur.parent;
      continue;
    }
    break;
  }
  return false;
}

function extractTypeScript(ctx: ExtractorContext): Extraction {
  const { path, root } = ctx;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const seenNodes = new Set<string>();
  const seenEdges = new Set<string>();
  const callables = new Map<string, string>();
  const callCandidates: CallCandidate[] = [];
  const importBindings: ImportBinding[] = [];
  const reExports: ReExport[] = [];
  const typeRefs: TypeReference[] = [];

  const fid = fileId(path);
  addNode({ id: fid, label: basename(path), kind: "file", sourceFile: path });

  function addNode(node: GraphNode): void {
    if (seenNodes.has(node.id)) return;
    seenNodes.add(node.id);
    nodes.push(node);
  }
  function addEdge(edge: GraphEdge): void {
    const key = `${edge.source}->${edge.target}:${edge.relation}`;
    if (seenEdges.has(key)) return;
    seenEdges.add(key);
    edges.push(edge);
  }
  function addModuleImport(spec: string): void {
    const mid = moduleId(spec);
    addNode({ id: mid, label: spec, kind: "module", sourceFile: spec });
    addEdge({ source: fid, target: mid, relation: "imports", confidence: "EXTRACTED" });
  }
  function defineSymbol(
    name: string,
    kind: GraphNode["kind"],
    node: Node,
    parentId: string,
    opts: { qualified?: string; signature?: string; exported?: boolean } = {},
  ): string {
    const id = symbolId(path, opts.qualified ?? name);
    addNode({
      id,
      label: name,
      kind,
      sourceFile: path,
      sourceLocation: lineLabel(node),
      ...(opts.signature ? { signature: opts.signature } : {}),
      ...(opts.exported ? { exported: true } : {}),
    });
    addEdge({ source: parentId, target: id, relation: "defines", confidence: "EXTRACTED" });
    return id;
  }

  // --- Pass 1: declarations, imports, re-exports, class heritage -------------
  function collect(node: Node): void {
    switch (node.type) {
      case "import_statement": {
        const spec = moduleSpecifier(node);
        if (spec) {
          addModuleImport(spec);
          collectImportBindings(node, spec);
        }
        return;
      }
      case "export_statement": {
        const spec = moduleSpecifier(node);
        if (spec) {
          addModuleImport(spec);
          collectReExports(node, spec);
          return;
        }
        break;
      }
      case "function_declaration": {
        const name = node.childForFieldName("name")?.text;
        if (name) {
          const sig = fnSignature(node);
          callables.set(
            name,
            defineSymbol(name, "function", node, fid, {
              ...(sig ? { signature: sig } : {}),
              exported: isExported(node),
            }),
          );
        }
        break;
      }
      case "class_declaration": {
        const name = node.childForFieldName("name")?.text;
        if (name) {
          const classNodeId = defineSymbol(name, "class", node, fid, {
            exported: isExported(node),
          });
          collectClassHeritage(node, classNodeId);
          const body = node.childForFieldName("body");
          for (const member of body?.namedChildren ?? []) {
            if (member?.type !== "method_definition") continue;
            const method = member.childForFieldName("name")?.text;
            if (method) {
              const sig = fnSignature(member);
              defineSymbol(method, "method", member, classNodeId, {
                qualified: `${name}.${method}`,
                ...(sig ? { signature: sig } : {}),
              });
            }
          }
        }
        break;
      }
      case "interface_declaration": {
        const name = node.childForFieldName("name")?.text;
        if (name) {
          const ifaceId = defineSymbol(name, "interface", node, fid, {
            exported: isExported(node),
          });
          for (const child of node.namedChildren) {
            if (child?.type === "extends_type_clause") {
              for (const t of child.namedChildren) {
                const targetName = bareTypeName(t);
                if (targetName) typeRefs.push({ sourceId: ifaceId, targetName, relation: "extends" });
              }
            }
          }
        }
        break;
      }
      case "type_alias_declaration": {
        const name = node.childForFieldName("name")?.text;
        if (name) {
          defineSymbol(name, "type", node, fid, { exported: isExported(node) });
        }
        break;
      }
      case "enum_declaration": {
        const name = node.childForFieldName("name")?.text;
        if (name) {
          defineSymbol(name, "enum", node, fid, { exported: isExported(node) });
        }
        break;
      }
      case "variable_declarator": {
        if (declaratorIsCallable(node)) {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            const sig = fnSignature(node.childForFieldName("value"));
            callables.set(
              name,
              defineSymbol(name, "function", node, fid, {
                ...(sig ? { signature: sig } : {}),
                exported: isExported(node),
              }),
            );
          }
        }
        break;
      }
    }
    for (const child of node.namedChildren) if (child) collect(child);
  }

  function collectImportBindings(importNode: Node, spec: string): void {
    const clause = importNode.namedChildren.find((c) => c?.type === "import_clause");
    if (!clause) return;
    for (const part of clause.namedChildren) {
      if (!part) continue;
      if (part.type === "identifier") {
        importBindings.push({ fileId: fid, localName: part.text, importedName: "default", specifier: spec });
      } else if (part.type === "namespace_import") {
        const ident = part.namedChildren.find((c) => c?.type === "identifier");
        if (ident) {
          importBindings.push({ fileId: fid, localName: ident.text, importedName: "*", specifier: spec });
        }
      } else if (part.type === "named_imports") {
        for (const item of part.namedChildren) {
          if (item?.type !== "import_specifier") continue;
          const importedName = item.childForFieldName("name")?.text;
          const localName = item.childForFieldName("alias")?.text ?? importedName;
          if (importedName && localName) {
            importBindings.push({ fileId: fid, localName, importedName, specifier: spec });
          }
        }
      }
    }
  }

  function collectReExports(exportNode: Node, spec: string): void {
    const clause = exportNode.namedChildren.find((c) => c?.type === "export_clause");
    if (!clause) {
      // `export * from "./x"` or `export * as ns from "./x"`.
      const ns = exportNode.namedChildren.find((c) => c?.type === "namespace_export");
      const exportedName = ns?.namedChildren.find((c) => c?.type === "identifier")?.text ?? "*";
      reExports.push({ fileId: fid, specifier: spec, exportedName, originalName: "*" });
      return;
    }
    for (const item of clause.namedChildren) {
      if (item?.type !== "export_specifier") continue;
      const originalName = item.childForFieldName("name")?.text;
      const exportedName = item.childForFieldName("alias")?.text ?? originalName;
      if (originalName && exportedName) {
        reExports.push({ fileId: fid, specifier: spec, exportedName, originalName });
      }
    }
  }

  function collectClassHeritage(classNode: Node, classNodeId: string): void {
    const heritage = classNode.namedChildren.find((c) => c?.type === "class_heritage");
    if (!heritage) return;
    for (const clause of heritage.namedChildren) {
      if (!clause) continue;
      if (clause.type === "extends_clause") {
        for (const t of clause.namedChildren) {
          const targetName = bareTypeName(t);
          if (targetName) typeRefs.push({ sourceId: classNodeId, targetName, relation: "extends" });
        }
      } else if (clause.type === "implements_clause") {
        for (const t of clause.namedChildren) {
          const targetName = bareTypeName(t);
          if (targetName) typeRefs.push({ sourceId: classNodeId, targetName, relation: "implements" });
        }
      }
    }
  }

  collect(root);

  // --- Pass 2: call graph & instantiations (`new Foo()`) ---------------------
  function calls(
    node: Node,
    enclosing: string | undefined,
    className: string | undefined,
    locals: Map<string, string>,
  ): void {
    let current = enclosing;
    let nextClass = className;
    let nextLocals = locals;
    switch (node.type) {
      case "class_declaration":
        nextClass = node.childForFieldName("name")?.text ?? className;
        break;
      case "function_declaration": {
        const name = node.childForFieldName("name")?.text;
        if (name) current = symbolId(path, name);
        nextLocals = paramTypes(node);
        break;
      }
      case "method_definition": {
        const name = node.childForFieldName("name")?.text;
        if (name && className) current = symbolId(path, `${className}.${name}`);
        nextLocals = paramTypes(node);
        break;
      }
      case "variable_declarator": {
        if (declaratorIsCallable(node)) {
          const name = node.childForFieldName("name")?.text;
          if (name) current = symbolId(path, name);
          nextLocals = paramTypes(node.childForFieldName("value"));
        }
        break;
      }
      case "new_expression": {
        const ctor = node.childForFieldName("constructor");
        const targetName = bareTypeName(ctor);
        if (targetName) {
          typeRefs.push({ sourceId: current ?? fid, targetName, relation: "uses" });
        }
        break;
      }
      case "call_expression": {
        const callee = node.childForFieldName("function");
        const callerId = current ?? fid;
        if (!callee) break;
        if (callee.type === "identifier") {
          const target = callables.get(callee.text);
          if (target && target !== callerId) {
            addEdge({ source: callerId, target, relation: "calls", confidence: "INFERRED" });
          } else if (!target) {
            callCandidates.push({ callerId, calleeName: callee.text });
          }
        } else if (callee.type === "member_expression") {
          const object = callee.childForFieldName("object");
          const name = callee.childForFieldName("property")?.text;
          if (!name) break;
          if (object?.type === "this") {
            if (className) {
              const target = symbolId(path, `${className}.${name}`);
              if (seenNodes.has(target) && target !== callerId) {
                addEdge({ source: callerId, target, relation: "calls", confidence: "INFERRED" });
              }
            }
          } else {
            const receiverHint =
              object?.type === "identifier" ? (locals.get(object.text) ?? object.text) : undefined;
            callCandidates.push({
              callerId,
              calleeName: name,
              ...(receiverHint ? { receiverHint } : {}),
            });
          }
        }
        break;
      }
    }
    for (const child of node.namedChildren) if (child) calls(child, current, nextClass, nextLocals);
  }
  calls(root, undefined, undefined, new Map());

  return {
    nodes,
    edges,
    ...(callCandidates.length ? { callCandidates } : {}),
    ...(importBindings.length ? { importBindings } : {}),
    ...(reExports.length ? { reExports } : {}),
    ...(typeRefs.length ? { typeRefs } : {}),
  };
}

export const typescriptExtractor: Extractor = {
  language: "typescript",
  extract: extractTypeScript,
};

export const tsxExtractor: Extractor = { language: "tsx", extract: extractTypeScript };
export const javascriptExtractor: Extractor = {
  language: "javascript",
  extract: extractTypeScript,
};

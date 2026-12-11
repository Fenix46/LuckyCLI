/**
 * File detection + language dispatch for graph extraction.
 *
 * Ported from graphify's detect.py (collect_files + CODE_EXTENSIONS): walk a
 * project tree, skip junk dirs, and map each source file to the language whose
 * extractor should handle it. Reuses LuckyCLI's existing file walker so we
 * honour the same ignore rules as the search tools.
 */
import { basename, extname } from "node:path";
import { PROJECT_MEMORY_DIR } from "../project-memory.js";
import { walkFiles } from "../tools/builtin/fs-search.js";
import type { GraphLanguage } from "./extract/parser.js";

/**
 * File extension → language. Only the initially-supported languages are listed;
 * graphify covers ~30 more, which we add one extractor slice at a time.
 */
const EXT_TO_LANGUAGE: Record<string, GraphLanguage> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".pyi": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".rb": "ruby",
  ".cs": "csharp",
  ".php": "php",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".cxx": "cpp",
  ".hpp": "cpp",
  ".hh": "cpp",
  ".hxx": "cpp",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".swift": "swift",
  ".dart": "dart",
  ".json": "json",
  ".jsonc": "json",
  ".toml": "toml",
  ".html": "html",
  ".htm": "html",
};

/** The language for a path, or undefined if no extractor handles it. */
export function languageForPath(path: string): GraphLanguage | undefined {
  return EXT_TO_LANGUAGE[extname(path).toLowerCase()];
}

export interface DetectedFile {
  /** Repo-relative path. */
  relPath: string;
  /** Absolute path. */
  absPath: string;
  /** Language to extract with. */
  language: GraphLanguage;
}

const IGNORED_SEGMENTS = new Set([
  PROJECT_MEMORY_DIR,
  ".claude",
  ".antigravitycli",
  "vendor",
]);

const IGNORED_BASENAMES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "cargo.lock",
  "poetry.lock",
  "composer.lock",
]);

function isIgnoredPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((seg) => IGNORED_SEGMENTS.has(seg))) return true;
  const base = basename(normalized).toLowerCase();
  if (IGNORED_BASENAMES.has(base)) return true;
  if (base.endsWith(".min.js") || base.endsWith(".d.ts")) return true;
  return false;
}

/**
 * Walk `root` and yield every file an extractor can handle. Junk directories
 * (`.lucky/`, `.claude/`, `vendor/` at any depth) and lockfiles are skipped so
 * the graph stays focused on project source code.
 */
export async function* detectFiles(
  root: string,
  signal?: AbortSignal,
  excludes: string[] = [],
): AsyncGenerator<DetectedFile> {
  for await (const file of walkFiles(root, signal)) {
    if (excludes.some((exclude) => file.relPath === exclude || file.relPath.startsWith(`${exclude}/`))) continue;
    if (isIgnoredPath(file.relPath)) continue;
    const language = languageForPath(file.relPath);
    if (language) {
      yield { relPath: file.relPath, absPath: file.absPath, language };
    }
  }
}

/** Collect all detectable files under `root` into an array. */
export async function collectFiles(root: string, signal?: AbortSignal, excludes: string[] = []): Promise<DetectedFile[]> {
  const out: DetectedFile[] = [];
  for await (const file of detectFiles(root, signal, excludes)) out.push(file);
  return out;
}

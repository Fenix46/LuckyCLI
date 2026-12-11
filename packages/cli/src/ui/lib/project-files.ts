import { existsSync, readFileSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const IGNORED_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  ".lucky",
  ".next",
  ".nuxt",
  ".venv",
  "__pycache__",
  "build",
  "coverage",
  "dist",
  "dist-bin",
  "node_modules",
  "out",
  "target",
  "vendor",
]);

/**
 * Bounded breadth-first list of project files for `@file` prompt completion.
 * Skips heavy/generated directories so startup stays fast on large repos.
 */
export async function listProjectFiles(cwd: string, limit = 2_000): Promise<string[]> {
  const results: string[] = [];
  const queue: string[] = [""];

  while (queue.length > 0 && results.length < limit) {
    const relDir = queue.shift()!;
    const absDir = relDir ? join(cwd, relDir) : cwd;
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (results.length >= limit) break;
      const name = entry.name;
      if (name === ".DS_Store") continue;
      const rel = relDir ? `${relDir}/${name}` : name;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(name)) queue.push(rel);
      } else if (entry.isFile()) {
        results.push(rel);
      }
    }
  }

  return results;
}

/**
 * Read the current git branch (or short detached HEAD SHA) by walking up to
 * `.git/HEAD` without spawning a subprocess. Returns undefined outside git.
 */
export function detectGitBranch(cwd: string): string | undefined {
  let dir = cwd;
  for (let depth = 0; depth < 12; depth++) {
    const gitPath = join(dir, ".git");
    if (existsSync(gitPath)) {
      try {
        let headPath = join(gitPath, "HEAD");
        if (statSync(gitPath).isFile()) {
          // Worktree or submodule: `.git` is a file with `gitdir: <path>`.
          const content = readFileSync(gitPath, "utf8").trim();
          const match = /^gitdir:\s*(.+)$/.exec(content);
          if (!match) return undefined;
          const resolved = join(dir, match[1]!.trim());
          headPath = join(resolved, "HEAD");
        }
        const head = readFileSync(headPath, "utf8").trim();
        if (head.startsWith("ref: refs/heads/")) {
          return head.slice("ref: refs/heads/".length);
        }
        if (/^[0-9a-f]{7,40}$/i.test(head)) {
          return head.slice(0, 7);
        }
        return undefined;
      } catch {
        return undefined;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Whether the project has a built knowledge graph on disk. */
export function hasProjectGraph(cwd: string): boolean {
  return existsSync(join(cwd, ".lucky", "graph", "graph.json"));
}

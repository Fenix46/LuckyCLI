/**
 * Generates a Homebrew formula (`Formula/lucky.rb`) from a release tag and its
 * `SHA256SUMS` file so users can install via `brew install Fenix46/tap/lucky`.
 *
 * Usage:
 *   npx tsx scripts/homebrew-formula.ts --version v0.8.9 --checksums dist-bin/SHA256SUMS [--out dist-bin/lucky.rb]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const REPO = "Fenix46/LuckyCLI";
const BINARIES = {
  darwinArm64: "lucky-darwin-arm64",
  darwinX64: "lucky-darwin-x64",
  linuxArm64: "lucky-linux-arm64",
  linuxX64: "lucky-linux-x64",
} as const;

export function parseChecksums(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    const [, sha, filename] = match;
    if (sha && filename) map.set(filename.trim(), sha.toLowerCase());
  }
  return map;
}

export function renderHomebrewFormula(tag: string, checksums: Map<string, string>): string {
  const version = tag.replace(/^v/, "");
  const getSha = (file: string): string => {
    const sha = checksums.get(file);
    if (!sha) throw new Error(`Missing SHA-256 entry for ${file}`);
    return sha;
  };

  const baseUrl = `https://github.com/${REPO}/releases/download/v${version}`;
  return [
    "class Lucky < Formula",
    '  desc "Single-binary, multi-provider terminal coding agent with a tree-sitter knowledge graph"',
    `  homepage "https://github.com/${REPO}"`,
    `  version "${version}"`,
    '  license "Apache-2.0"',
    "",
    "  on_macos do",
    "    if Hardware::CPU.arm?",
    `      url "${baseUrl}/${BINARIES.darwinArm64}"`,
    `      sha256 "${getSha(BINARIES.darwinArm64)}"`,
    "    else",
    `      url "${baseUrl}/${BINARIES.darwinX64}"`,
    `      sha256 "${getSha(BINARIES.darwinX64)}"`,
    "    end",
    "  end",
    "",
    "  on_linux do",
    "    if Hardware::CPU.arm?",
    `      url "${baseUrl}/${BINARIES.linuxArm64}"`,
    `      sha256 "${getSha(BINARIES.linuxArm64)}"`,
    "    else",
    `      url "${baseUrl}/${BINARIES.linuxX64}"`,
    `      sha256 "${getSha(BINARIES.linuxX64)}"`,
    "    end",
    "  end",
    "",
    "  def install",
    "    binary = Dir.glob(\"lucky-*\").first",
    '    bin.install binary => "lucky"',
    "  end",
    "",
    "  test do",
    '    assert_match version.to_s, shell_output("#{bin}/lucky --version")',
    "  end",
    "end",
    "",
  ].join("\n");
}

function main() {
  const argv = process.argv.slice(2);
  let version = "";
  let checksumsPath = "";
  let outPath = "";

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--version" && next) {
      version = next;
      i++;
    } else if (flag === "--checksums" && next) {
      checksumsPath = resolve(next);
      i++;
    } else if (flag === "--out" && next) {
      outPath = resolve(next);
      i++;
    }
  }

  if (!version || !checksumsPath) {
    console.error("Usage: npx tsx scripts/homebrew-formula.ts --version vX.Y.Z --checksums <SHA256SUMS> [--out <file>]");
    process.exit(1);
  }

  const checksums = parseChecksums(readFileSync(checksumsPath, "utf8"));
  const formula = renderHomebrewFormula(version, checksums);
  if (outPath) {
    writeFileSync(outPath, formula, "utf8");
    console.log(`Wrote Homebrew formula to ${outPath}`);
  } else {
    process.stdout.write(formula);
  }
}

main();

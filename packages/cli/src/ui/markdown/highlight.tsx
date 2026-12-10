import { Text } from "../../vendor/ink-compat.js";
import React from "react";
import { link as terminalLink, LINK_END } from "../../vendor/ink/termio/osc.js";
import type { Theme } from "../themes.js";

/**
 * Tokenize inline Markdown into themed Ink nodes:
 * - `` `code` ``
 * - `[label](https://...)` (clickable OSC-8 terminal hyperlink)
 * - `**bold**`
 * - `~~strikethrough~~`
 * - `*italic*`
 */
const INLINE_RE =
  /(`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\s][^*\n]*?\*)/g;

export function parseInlineMarkdown(text: string, theme: Theme): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      parts.push(<Text key={key++}>{text.slice(lastIndex, idx)}</Text>);
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <Text key={key++} color={theme.accent}>
          {token.slice(1, -1)}
        </Text>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, url] = linkMatch;
        parts.push(
          <Text key={key++} color={theme.accent} underline>
            {`${terminalLink(url!)}${label}${LINK_END}`}
          </Text>,
        );
      } else {
        parts.push(<Text key={key++}>{token}</Text>);
      }
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <Text key={key++} bold color={theme.text}>
          {token.slice(2, -2)}
        </Text>,
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      parts.push(
        <Text key={key++} strikethrough color={theme.muted}>
          {token.slice(2, -2)}
        </Text>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <Text key={key++} italic color={theme.text}>
          {token.slice(1, -1)}
        </Text>,
      );
    } else {
      parts.push(<Text key={key++}>{token}</Text>);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(<Text key={key++}>{text.slice(lastIndex)}</Text>);
  }

  return parts.length > 0 ? parts : [text];
}

const HASH_COMMENT_LANGS = new Set([
  "python", "py", "bash", "sh", "zsh", "shell", "yaml", "yml", "toml", "ruby", "rb", "dockerfile", "makefile",
]);
const SQL_COMMENT_LANGS = new Set(["sql", "postgres", "postgresql", "sqlite", "mysql"]);

const KEYWORDS_BY_FAMILY: Record<string, Set<string>> = {
  js: new Set([
    "const", "let", "var", "function", "return", "import", "export", "from", "default",
    "class", "extends", "implements", "interface", "type", "enum", "new", "typeof", "keyof",
    "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "try", "catch",
    "finally", "throw", "async", "await", "yield", "of", "in", "as", "readonly", "private",
    "public", "protected", "static", "abstract", "override",
  ]),
  py: new Set([
    "def", "class", "return", "import", "from", "as", "if", "elif", "else", "for", "while",
    "break", "continue", "try", "except", "finally", "raise", "with", "yield", "async", "await",
    "lambda", "pass", "in", "is", "not", "and", "or", "global", "nonlocal", "match", "case",
  ]),
  rust: new Set([
    "fn", "let", "mut", "const", "pub", "struct", "enum", "impl", "trait", "for", "in", "while",
    "loop", "if", "else", "match", "return", "use", "mod", "crate", "where", "async", "await",
    "move", "ref", "type", "unsafe", "extern", "dyn", "break", "continue",
  ]),
  go: new Set([
    "func", "var", "const", "type", "struct", "interface", "package", "import", "return", "if",
    "else", "for", "range", "switch", "case", "default", "break", "continue", "go", "defer",
    "select", "chan", "map", "fallthrough",
  ]),
  c: new Set([
    "int", "long", "short", "char", "float", "double", "void", "bool", "struct", "union", "enum",
    "typedef", "const", "static", "extern", "inline", "return", "if", "else", "for", "while",
    "do", "switch", "case", "break", "continue", "sizeof", "class", "public", "private",
    "protected", "virtual", "override", "template", "typename", "namespace", "using", "auto",
    "new", "delete", "try", "catch", "throw", "final", "abstract", "package", "import",
  ]),
  sh: new Set([
    "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "until", "case",
    "esac", "function", "return", "export", "local", "set", "unset", "exit", "echo", "cd",
  ]),
  sql: new Set([
    "SELECT", "FROM", "WHERE", "JOIN", "LEFT", "RIGHT", "INNER", "OUTER", "ON", "GROUP", "BY",
    "ORDER", "LIMIT", "OFFSET", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "CREATE",
    "TABLE", "ALTER", "DROP", "INDEX", "AS", "AND", "OR", "NOT", "IN", "IS", "NULL", "DISTINCT",
    "HAVING", "UNION", "CASE", "WHEN", "THEN", "ELSE", "END", "PRIMARY", "KEY",
  ]),
};

const BUILTINS = new Set([
  "string", "number", "boolean", "any", "void", "unknown", "never", "null", "undefined",
  "true", "false", "True", "False", "None", "nil", "self", "Self", "this", "super",
  "Object", "Array", "Promise", "Map", "Set", "Error", "Result", "Option", "Vec", "String",
  "console", "print", "println", "fmt", "std", "i32", "i64", "u32", "u64", "usize", "f64", "str",
]);

function languageFamily(lang: string): string {
  switch (lang) {
    case "python":
    case "py":
      return "py";
    case "rust":
    case "rs":
      return "rust";
    case "go":
    case "golang":
      return "go";
    case "c":
    case "cpp":
    case "c++":
    case "h":
    case "hpp":
    case "java":
    case "kotlin":
    case "kt":
    case "csharp":
    case "cs":
    case "swift":
    case "dart":
      return "c";
    case "bash":
    case "sh":
    case "zsh":
    case "shell":
      return "sh";
    case "sql":
    case "postgres":
    case "postgresql":
    case "sqlite":
    case "mysql":
      return "sql";
    default:
      return "js";
  }
}

/**
 * Find the start index of a line comment OUTSIDE string literals so URLs like
 * `"https://example.com"` inside strings are never misparsed as `//` comments.
 */
export function findLineCommentStart(line: string, language: string): number {
  const lang = language.toLowerCase();
  const commentToken = HASH_COMMENT_LANGS.has(lang)
    ? "#"
    : SQL_COMMENT_LANGS.has(lang)
      ? "--"
      : lang === "json"
        ? ""
        : "//";
  if (!commentToken) return -1;

  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        i++; // skip escaped character
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (line.startsWith(commentToken, i)) {
      return i;
    }
  }
  return -1;
}

export function highlightCodeLine(line: string, language: string, theme: Theme): React.ReactNode[] {
  const lowercaseLang = language.toLowerCase();
  const commentIdx = findLineCommentStart(line, lowercaseLang);
  if (commentIdx >= 0) {
    const codePart = line.slice(0, commentIdx);
    const commentPart = line.slice(commentIdx);
    return [
      ...highlightCodeCode(codePart, lowercaseLang, theme),
      <Text key="comment" color={theme.muted} italic>{commentPart}</Text>,
    ];
  }
  return highlightCodeCode(line, lowercaseLang, theme);
}

export function highlightCodeCode(code: string, language: string, theme: Theme): React.ReactNode[] {
  if (!code) return [];
  const family = languageFamily(language.toLowerCase());
  const keywords = KEYWORDS_BY_FAMILY[family] ?? KEYWORDS_BY_FAMILY.js!;
  const isSql = family === "sql";

  // Match double/single/backtick strings (with escapes), identifiers, or numbers.
  const tokenRe = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of code.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      elements.push(<Text key={key++}>{code.slice(lastIndex, idx)}</Text>);
    }
    const token = match[0];
    const first = token[0];
    if (first === '"' || first === "'" || first === "`") {
      elements.push(<Text key={key++} color={theme.success}>{token}</Text>);
    } else if (first !== undefined && first >= "0" && first <= "9") {
      elements.push(<Text key={key++} color={theme.warning}>{token}</Text>);
    } else if (keywords.has(isSql ? token.toUpperCase() : token)) {
      elements.push(<Text key={key++} color={theme.primary} bold>{token}</Text>);
    } else if (BUILTINS.has(token)) {
      elements.push(<Text key={key++} color={theme.accent}>{token}</Text>);
    } else {
      elements.push(<Text key={key++}>{token}</Text>);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < code.length) {
    elements.push(<Text key={key++}>{code.slice(lastIndex)}</Text>);
  }

  return elements;
}

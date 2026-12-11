import React from "react";
import { describe, expect, it } from "vitest";
import { THEMES } from "../themes.js";
import { findLineCommentStart, highlightCodeLine, parseInlineMarkdown } from "./highlight.js";

const theme = THEMES[0]!;

describe("findLineCommentStart", () => {
  it("ignores // inside double, single, and template strings (e.g. URLs)", () => {
    expect(findLineCommentStart('const url = "https://api.example.com/v1";', "ts")).toBe(-1);
    expect(findLineCommentStart("const url = 'https://example.com'; // real comment", "ts")).toBe(35);
    expect(findLineCommentStart("const u = `https://example.com/${id}`;", "ts")).toBe(-1);
  });

  it("handles hash comments in python/bash and -- comments in SQL", () => {
    expect(findLineCommentStart('echo "a # not comment" # real', "bash")).toBe(23);
    expect(findLineCommentStart("SELECT '--not' -- real", "sql")).toBe(15);
    expect(findLineCommentStart('{"url": "https://example.com"}', "json")).toBe(-1);
  });
});

describe("highlightCodeLine", () => {
  it("preserves URL strings without splitting them as comments", () => {
    const nodes = highlightCodeLine('const url = "https://github.com/Fenix46/LuckyCLI";', "ts", theme);
    const hasCommentNode = nodes.some(
      (n) => React.isValidElement(n) && n.key === "comment",
    );
    expect(hasCommentNode).toBe(false);
  });

  it("highlights Rust and Go keywords", () => {
    const rust = highlightCodeLine("pub async fn run() -> Result<()>", "rust", theme);
    expect(rust.length).toBeGreaterThan(3);
    const go = highlightCodeLine("func main() { defer close() }", "go", theme);
    expect(go.length).toBeGreaterThan(3);
  });
});

describe("parseInlineMarkdown", () => {
  it("parses bold, italic, strikethrough, inline code, and OSC-8 links", () => {
    const nodes = parseInlineMarkdown(
      "Use **bold**, *italic*, ~~old~~, `code`, and [Lucky](https://example.com).",
      theme,
    );
    const elements = nodes.filter((n): n is React.ReactElement<{ bold?: boolean; italic?: boolean; strikethrough?: boolean; underline?: boolean; children?: string }> =>
      React.isValidElement(n),
    );
    expect(elements.some((e) => e.props.bold && e.props.children === "bold")).toBe(true);
    expect(elements.some((e) => e.props.italic && e.props.children === "italic")).toBe(true);
    expect(elements.some((e) => e.props.strikethrough && e.props.children === "old")).toBe(true);
    expect(elements.some((e) => e.props.children === "code")).toBe(true);
    expect(elements.some((e) => e.props.underline && String(e.props.children).includes("Lucky"))).toBe(true);
  });
});

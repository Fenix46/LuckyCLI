import { describe, expect, it } from "vitest";
import {
  cursorDown,
  cursorUp,
  deleteForward,
  deleteWordLeft,
  lineEnd,
  lineStart,
  wordLeft,
  wordRight,
} from "./line-edit.js";

describe("line-edit word primitives", () => {
  const text = "fix the  parser bug";

  it("wordLeft jumps to the start of the previous word", () => {
    expect(wordLeft(text, text.length)).toBe(16); // before "bug"
    expect(wordLeft(text, 16)).toBe(9); // before "parser"
    expect(wordLeft(text, 9)).toBe(4); // skips the double space
    expect(wordLeft(text, 4)).toBe(0);
    expect(wordLeft(text, 0)).toBe(0);
  });

  it("wordRight jumps past the end of the next word", () => {
    expect(wordRight(text, 0)).toBe(3); // after "fix"
    expect(wordRight(text, 3)).toBe(7); // after "the"
    expect(wordRight(text, 7)).toBe(15); // skips the double space, after "parser"
    expect(wordRight(text, text.length)).toBe(text.length);
  });

  it("deleteWordLeft removes the previous word and trailing gap", () => {
    expect(deleteWordLeft("fix the bug", 11)).toEqual({ text: "fix the ", offset: 8 });
    expect(deleteWordLeft("fix the ", 8)).toEqual({ text: "fix ", offset: 4 });
    expect(deleteWordLeft("word", 4)).toEqual({ text: "", offset: 0 });
    expect(deleteWordLeft("", 0)).toEqual({ text: "", offset: 0 });
  });

  it("handles newlines and tabs as separators", () => {
    expect(wordLeft("a\nbb", 4)).toBe(2);
    expect(wordRight("a\tbb cc", 1)).toBe(4);
  });

  it("clamps offsets outside the text", () => {
    expect(wordLeft("ab", 99)).toBe(0);
    expect(wordRight("ab", -1)).toBe(2);
  });

  it("moves cursor up and down across multi-line prompts", () => {
    const multi = "first line\nhi\nthird line";
    expect(cursorUp(multi, 4)).toBeNull();
    expect(cursorDown(multi, 4)).toBe(13); // clamped to end of "hi"
    expect(cursorDown(multi, 13)).toBe(16); // column 2 on "third line"
    expect(cursorUp(multi, 18)).toBe(13); // clamped to end of "hi"
    expect(cursorDown(multi, 18)).toBeNull();
  });

  it("finds line start/end and deletes forward", () => {
    const multi = "abc\ndef\nghi";
    expect(lineStart(multi, 5)).toBe(4);
    expect(lineEnd(multi, 5)).toBe(7);
    expect(deleteForward("abc", 1)).toEqual({ text: "ac", offset: 1 });
    expect(deleteForward("abc", 3)).toEqual({ text: "abc", offset: 3 });
  });
});

/**
 * Pure cursor/word primitives for the prompt's readline-style shortcuts.
 * Word boundaries follow the common shell behavior: a word is a run of
 * non-whitespace; jumps skip any whitespace between the cursor and the word.
 */

/** Offset of the start of the word left of `offset` (Alt+←, Ctrl+W target). */
export function wordLeft(text: string, offset: number): number {
  let i = Math.max(0, Math.min(offset, text.length));
  while (i > 0 && isSpace(text[i - 1]!)) i--;
  while (i > 0 && !isSpace(text[i - 1]!)) i--;
  return i;
}

/** Offset just past the end of the word right of `offset` (Alt+→). */
export function wordRight(text: string, offset: number): number {
  let i = Math.max(0, Math.min(offset, text.length));
  while (i < text.length && isSpace(text[i]!)) i++;
  while (i < text.length && !isSpace(text[i]!)) i++;
  return i;
}

/** Delete the word left of the cursor (Ctrl+W). */
export function deleteWordLeft(
  text: string,
  offset: number,
): { text: string; offset: number } {
  const start = wordLeft(text, offset);
  return { text: text.slice(0, start) + text.slice(offset), offset: start };
}

/** Delete the single character under/right of the cursor (Ctrl+D). */
export function deleteForward(
  text: string,
  offset: number,
): { text: string; offset: number } {
  const pos = Math.max(0, Math.min(offset, text.length));
  if (pos >= text.length) return { text, offset: pos };
  return { text: text.slice(0, pos) + text.slice(pos + 1), offset: pos };
}

/** Start offset of the current logical line (Home). */
export function lineStart(text: string, offset: number): number {
  const pos = Math.max(0, Math.min(offset, text.length));
  const nl = text.lastIndexOf("\n", pos - 1);
  return nl === -1 ? 0 : nl + 1;
}

/** End offset of the current logical line (End). */
export function lineEnd(text: string, offset: number): number {
  const pos = Math.max(0, Math.min(offset, text.length));
  const nl = text.indexOf("\n", pos);
  return nl === -1 ? text.length : nl;
}

/**
 * Move the cursor up one logical line, preserving column where possible.
 * Returns `null` when already on the first line (so callers can fall back to
 * history recall).
 */
export function cursorUp(text: string, offset: number): number | null {
  const pos = Math.max(0, Math.min(offset, text.length));
  const curStart = lineStart(text, pos);
  if (curStart === 0) return null;
  const col = pos - curStart;
  const prevEnd = curStart - 1;
  const prevStart = lineStart(text, prevEnd);
  return Math.min(prevEnd, prevStart + col);
}

/**
 * Move the cursor down one logical line, preserving column where possible.
 * Returns `null` when already on the last line.
 */
export function cursorDown(text: string, offset: number): number | null {
  const pos = Math.max(0, Math.min(offset, text.length));
  const curEnd = lineEnd(text, pos);
  if (curEnd >= text.length) return null;
  const curStart = lineStart(text, pos);
  const col = pos - curStart;
  const nextStart = curEnd + 1;
  const nextEnd = lineEnd(text, nextStart);
  return Math.min(nextEnd, nextStart + col);
}

function isSpace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n";
}

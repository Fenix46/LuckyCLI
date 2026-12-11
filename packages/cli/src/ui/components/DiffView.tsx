import { Box, Text } from "../../vendor/ink-compat.js";
import React from "react";
import type { DiffHunk, FileDiff } from "@luckycli/core";
import type { Theme } from "../themes.js";

/** Cap on rendered change+context rows per file, to keep the transcript sane. */
const MAX_RENDERED_LINES = 20;

/**
 * Themed unified-diff renderer: per-file header with +N −M counts, hunks with
 * line numbers, added/removed lines on the theme's diff backgrounds. Used both
 * in the transcript (after edits run) and in the approval preview.
 */
export function DiffView({
  diffs,
  theme,
  width,
  header = true,
}: {
  diffs: FileDiff[];
  theme: Theme;
  width: number;
  /**
   * Per-file "path +N −M" header. A tool row already names the file and the
   * counts, so it renders a single-file diff without one.
   */
  header?: boolean;
}): React.JSX.Element {
  return (
    <Box flexDirection="column">
      {diffs.map((diff, index) => (
        <FileDiffView
          key={`${index}:${diff.path}`}
          diff={diff}
          theme={theme}
          width={width}
          header={header || diffs.length > 1}
        />
      ))}
    </Box>
  );
}

/** "+3 −1" change counts, colored, for headers and tool rows. */
export function DiffStats({ diff, theme }: { diff: Pick<FileDiff, "additions" | "deletions">; theme: Theme }): React.JSX.Element {
  return (
    <Text>
      {diff.additions > 0 ? <Text color={theme.success}>+{diff.additions}</Text> : null}
      {diff.additions > 0 && diff.deletions > 0 ? " " : ""}
      {diff.deletions > 0 ? <Text color={theme.error}>−{diff.deletions}</Text> : null}
    </Text>
  );
}

function FileDiffView({
  diff,
  theme,
  width,
  header,
}: {
  diff: FileDiff;
  theme: Theme;
  width: number;
  header: boolean;
}): React.JSX.Element {
  const deleted = !diff.created && diff.additions === 0 && diff.deletions > 0 && isFullDeletion(diff);
  const verb = diff.created ? "Created" : deleted ? "Deleted" : "Updated";
  // Widest line number in play, for a stable gutter.
  const gutter = Math.max(
    2,
    String(
      diff.hunks.reduce(
        (max, hunk) => Math.max(max, hunk.oldStart + hunk.oldLines, hunk.newStart + hunk.newLines),
        0,
      ),
    ).length,
  );
  const textWidth = Math.max(16, width - gutter - 4);

  let budget = MAX_RENDERED_LINES;
  const rendered: React.JSX.Element[] = [];
  let truncated = 0;
  for (const [hunkIndex, hunk] of diff.hunks.entries()) {
    if (budget <= 0) {
      truncated += hunk.lines.length;
      continue;
    }
    if (hunkIndex > 0 && budget > 0) {
      rendered.push(
        <Text key={`gap-${hunkIndex}`} color={theme.subtle}>
          {" ".repeat(gutter)} ⋮
        </Text>,
      );
    }
    for (let lineIndex = 0; lineIndex < hunk.lines.length; lineIndex++) {
      const line = hunk.lines[lineIndex]!;
      if (budget <= 0) {
        truncated += hunk.lines.length - lineIndex;
        break;
      }
      // Pair adjacent single del + add lines to highlight the exact intra-line
      // changed span (makes small edits pop out immediately on long lines).
      const prev = lineIndex > 0 ? hunk.lines[lineIndex - 1] : undefined;
      const next = hunk.lines[lineIndex + 1];
      let emphasis: [number, number] | undefined;
      if (line.type === "del" && next?.type === "add" && prev?.type !== "del") {
        emphasis = changedRange(clip(line.text, textWidth), clip(next.text, textWidth))[0];
      } else if (line.type === "add" && prev?.type === "del" && next?.type !== "add") {
        emphasis = changedRange(clip(prev.text, textWidth), clip(line.text, textWidth))[1];
      }
      budget--;
      rendered.push(
        <DiffLineView
          key={`${hunkIndex}-${lineIndex}`}
          line={line}
          gutter={gutter}
          textWidth={textWidth}
          theme={theme}
          {...(emphasis ? { emphasis } : {})}
        />,
      );
    }
  }

  return (
    <Box flexDirection="column">
      {header ? (
        <Text>
          <Text color={theme.accent}>{diff.path}</Text>
          <Text color={theme.muted}>  {verb.toLowerCase()}  </Text>
          <DiffStats diff={diff} theme={theme} />
        </Text>
      ) : null}
      <Box flexDirection="column">
        {rendered}
        {truncated > 0 ? (
          <Text color={theme.muted}>
            … +{truncated} more lines
          </Text>
        ) : null}
      </Box>
    </Box>
  );
}

function DiffLineView({
  line,
  gutter,
  textWidth,
  theme,
  emphasis,
}: {
  line: DiffHunk["lines"][number];
  gutter: number;
  textWidth: number;
  theme: Theme;
  /** Optional [start, end) range within the clipped line text to emphasize. */
  emphasis?: [number, number];
}): React.JSX.Element {
  const lineNo = line.type === "del" ? line.oldLine : line.newLine;
  const no = String(lineNo ?? "").padStart(gutter);
  const marker = line.type === "add" ? "+" : line.type === "del" ? "−" : " ";
  const text = clip(line.text, textWidth);
  if (line.type === "context") {
    return (
      <Text>
        <Text color={theme.subtle}>{no} </Text>
        <Text color={theme.muted}>{marker} {text}</Text>
      </Text>
    );
  }
  const bg = line.type === "add" ? theme.diffAddedBg : theme.diffRemovedBg;
  const accent = line.type === "add" ? theme.success : theme.error;
  const pad = text.length < textWidth ? " ".repeat(textWidth - text.length) : "";
  const hasEmphasis =
    emphasis !== undefined && emphasis[1] > emphasis[0] && emphasis[0] < text.length;
  return (
    <Text>
      <Text color={theme.subtle}>{no} </Text>
      <Text backgroundColor={bg} color={theme.text}>
        <Text backgroundColor={bg} color={accent}>{marker}</Text>
        {" "}
        {hasEmphasis ? (
          <>
            {text.slice(0, emphasis[0])}
            <Text backgroundColor={bg} color={accent} bold>
              {text.slice(emphasis[0], emphasis[1])}
            </Text>
            {text.slice(emphasis[1])}
          </>
        ) : (
          text
        )}
        {pad}
      </Text>
    </Text>
  );
}

/**
 * Compute the [start, end) changed spans between an old and new line via
 * common prefix/suffix matching. Returns undefined spans when the entire line
 * changed (no useful intra-line focus).
 */
export function changedRange(
  oldText: string,
  newText: string,
): [oldSpan: [number, number] | undefined, newSpan: [number, number] | undefined] {
  let prefix = 0;
  const minLen = Math.min(oldText.length, newText.length);
  while (prefix < minLen && oldText[prefix] === newText[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix++;
  }
  // If nothing is shared, the whole line is already highlighted by its background.
  if (prefix === 0 && suffix === 0) return [undefined, undefined];
  const oldEnd = oldText.length - suffix;
  const newEnd = newText.length - suffix;
  return [
    oldEnd > prefix ? [prefix, oldEnd] : undefined,
    newEnd > prefix ? [prefix, newEnd] : undefined,
  ];
}

function isFullDeletion(diff: FileDiff): boolean {
  return diff.hunks.every((hunk) => hunk.lines.every((line) => line.type !== "add"));
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\t/g, "  ");
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

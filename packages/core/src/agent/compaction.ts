import { buildSummarizationPrompt } from "../prompts/index.js";
import type { IProvider } from "../providers/IProvider.js";
import type { ContentPart, Message, ModelInfo, TextPart, TokenUsage } from "../providers/types.js";
import type { ContextStatus } from "./types.js";

// Compaction summaries are a mechanical, low-stakes task: run them on the
// cheapest model the provider exposes rather than the (possibly Opus-class)
// model driving the conversation. Falls back to the main model if the provider
// has no cheaper option.
export const SUMMARIZATION_MODEL_BY_PROVIDER: Record<string, string> = {
  claude: "claude-haiku-4-5-20251001",
  "openai-oauth": "gpt-6-luna",
  antigravity: "gemini-3.8-flash-low",
};

/** A resumed history at least this large (estimated) is compacted before its first turn. */
export const RESUME_COMPACT_MIN_TOKENS = 30_000;
/** Default absolute compaction ceiling (see compaction.maxContextTokens). */
export const DEFAULT_MAX_CONTEXT_TOKENS = 160_000;
// Old tool results are cleared once the context reaches this share of the
// compaction trigger. The newest results always stay intact, only large ones
// are cleared, and only when the batch frees a meaningful amount of text.
export const PRUNE_AT_RATIO = 0.5;
export const KEEP_RECENT_TOOL_RESULTS = 8;
export const PRUNE_MIN_RESULT_CHARS = 2_000;
export const PRUNE_MIN_BATCH_CHARS = 20_000;
export const PRUNED_PREFIX = "[Earlier";
/** Default chars-per-token, until measured usage calibrates it. */
export const CHARS_PER_TOKEN = 4;
// Bounds for the calibrated ratio: real tokenizers land around 3-4.5 on code
// and prose; anything outside means a server's usage report is off, not that
// the text is unusual.
export const MIN_CHARS_PER_TOKEN = 2;
export const MAX_CHARS_PER_TOKEN = 6;
/** Smallest request (chars) whose usage is trusted to calibrate the ratio. */
export const MIN_CALIBRATION_CHARS = 4_000;
/** Rough token cost of one image, in the chars unit of transcriptChars. */
const IMAGE_CHARS = 1_500 * CHARS_PER_TOKEN;
/** Steps of the current turn kept verbatim when compaction splits that turn. */
const KEEP_RECENT_STEPS = 3;
/**
 * Mid-turn, the older turns must hold at least this share of the transcript
 * for a turn-only compaction to be worth it; otherwise the current turn's
 * older steps are summarized too.
 */
export const TURN_SPLIT_MIN_SHARE = 0.3;
/** Growth (share of the trigger) needed before compacting again in the same turn. */
export const RECOMPACT_GROWTH_RATIO = 0.25;
/** Cap on the transcript one summarization request carries, in tokens. */
export const SUMMARY_INPUT_MAX_TOKENS = 100_000;
/** Share of the usable window one summarization request may fill. */
export const SUMMARY_INPUT_WINDOW_SHARE = 0.5;
export const MIN_SUMMARY_CHUNK_CHARS = 8_000;
export const IN_PROGRESS_NOTE =
  "The last user request in this transcript is still being worked on and will be repeated verbatim after your summary, followed by the most recent steps. Summarize the progress made on it so far: what was done, what was found, and what remains.";

/**
 * Size of a transcript in chars, the unit of the agent's token estimates.
 * Images have no text, so each counts as a typical image's token cost;
 * opaque reasoning state is left out.
 */
export function transcriptChars(messages: Message[]): number {
  let chars = 0;
  for (const message of messages) {
    for (const part of message.content) {
      switch (part.type) {
        case "text":
          chars += part.text.length;
          break;
        case "tool_call":
          chars += part.name.length + JSON.stringify(part.arguments).length;
          break;
        case "tool_result":
          chars += part.content.length;
          break;
        case "image":
          chars += IMAGE_CHARS;
          break;
        case "reasoning":
          break;
      }
    }
  }
  return chars;
}

export function findRecentTurnStart(messages: Message[], keepRecentTurns: number): number {
  let seenUsers = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role !== "user") continue;
    seenUsers += 1;
    if (seenUsers === keepRecentTurns) return i;
  }
  return 0;
}

export function lastUserIndex(messages: Message[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") return i;
  }
  return -1;
}

/**
 * Where to split the current turn: the start of its most recent steps, so
 * older steps can be summarized. Always an assistant message, so every kept
 * tool result still follows the call that produced it. -1 when the turn is
 * too short to split.
 */
export function findCurrentTurnSplit(history: Message[], turnStart: number): number {
  if (turnStart < 0) return -1;
  const steps: number[] = [];
  for (let i = turnStart + 1; i < history.length; i++) {
    if (history[i]?.role === "assistant") steps.push(i);
  }
  if (steps.length <= KEEP_RECENT_STEPS) return -1;
  return steps[steps.length - KEEP_RECENT_STEPS]!;
}

/**
 * Replace the content of old, large tool results in-place with a short note,
 * keeping the most recent ones intact. Runs in batches (only when enough text
 * would be freed) so the prompt-cache prefix is rewritten rarely.
 */
export function pruneToolResultsInHistory(
  history: Message[],
  charsPerToken: number,
): { freedTokens: number; clearedCalls: string[] } {
  const positions: Array<{ message: number; part: number }> = [];
  history.forEach((message, m) => {
    message.content.forEach((part, p) => {
      if (part.type === "tool_result") positions.push({ message: m, part: p });
    });
  });
  const candidates = positions
    .slice(0, Math.max(0, positions.length - KEEP_RECENT_TOOL_RESULTS))
    .filter(({ message, part }) => {
      const block = history[message]?.content[part];
      return (
        block?.type === "tool_result" &&
        block.content.length > PRUNE_MIN_RESULT_CHARS &&
        !block.content.startsWith(PRUNED_PREFIX)
      );
    });
  let freedChars = 0;
  for (const { message, part } of candidates) {
    const block = history[message]?.content[part];
    if (block?.type === "tool_result") freedChars += block.content.length;
  }
  if (freedChars < PRUNE_MIN_BATCH_CHARS) return { freedTokens: 0, clearedCalls: [] };

  const clearedCalls: string[] = [];
  for (const { message, part } of candidates) {
    const msg = history[message]!;
    const block = msg.content[part];
    if (block?.type !== "tool_result") continue;
    clearedCalls.push(block.toolCallId);
    const content = [...msg.content];
    content[part] = {
      ...block,
      content: `${PRUNED_PREFIX} ${block.name} output (${block.content.length} chars) was cleared to save context. Call the tool again if you still need it.]`,
    };
    history[message] = { ...msg, content };
  }
  return { freedTokens: Math.round(freedChars / charsPerToken), clearedCalls };
}

/** One serialized block per message, numbered in transcript order. */
export function serializeForSummary(messages: Message[]): string[] {
  return messages.map((message, index) => {
    const content = message.content.map(serializePart).filter(Boolean).join("\n");
    return `#${index + 1} ${message.role}\n${content}`;
  });
}

/** Group serialized blocks into transcripts of at most `budget` chars each. */
export function chunkBlocks(blocks: string[], budget: number): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const raw of blocks) {
    const block = truncate(raw, budget);
    if (current && current.length + block.length + 2 > budget) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${block}` : block;
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Summarize a slice of the transcript. A slice too large for one request
 * (e.g. compacting only after the provider already rejected the context as
 * too long) is summarized in parts, each folding in the summary so far.
 */
export async function summarizeTranscript(opts: {
  provider: IProvider;
  model: string;
  maxOutputTokens?: number;
  messages: Message[];
  budgetChars: number;
  note?: string;
}): Promise<string> {
  const blocks = serializeForSummary(opts.messages);
  let summary = "";
  for (const chunk of chunkBlocks(blocks, opts.budgetChars)) {
    const intro = summary
      ? `Summary of the conversation before the part below:\n${summary}\n\nThe conversation continues (fold it into one updated summary):\n\n`
      : "";
    const prompt = `${buildSummarizationPrompt()}${opts.note ? `\n\n${opts.note}` : ""}\n\n${intro}${chunk}`;
    // Deliberately no systemPrompt: the summarization prompt is self-contained,
    // and the agent's system prompt is irrelevant to summarizing and unable to
    // hit the cache on a cheaper summarization model.
    const response = await opts.provider.generate(
      [{ role: "user", content: [{ type: "text", text: prompt }] }],
      {
        model: opts.model,
        maxTokens: Math.min(2048, opts.maxOutputTokens ?? 2048),
      },
    );
    summary = response.content
      .filter((part): part is TextPart => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
  }
  return summary || "Earlier conversation was compacted, but the provider returned an empty summary.";
}

export function selectSummarizationModel(provider: IProvider, mainModel: string): string {
  const candidate = SUMMARIZATION_MODEL_BY_PROVIDER[provider.info.id];
  if (candidate && provider.info.availableModels?.includes(candidate)) {
    return candidate;
  }
  return mainModel;
}

export function computeUsableInputTokens(
  info: ModelInfo,
  contextWindow: number,
  reservedOutputTokens?: number,
  maxTokens?: number,
): number {
  if (info.maxInputTokens !== undefined) {
    return info.maxInputTokens;
  }
  const reserved =
    reservedOutputTokens ??
    maxTokens ??
    Math.min(20_000, info.maxOutputTokens ?? Math.floor(contextWindow * 0.1));
  return Math.max(0, contextWindow - reserved);
}

export function buildContextStatus(opts: {
  model: string;
  info: ModelInfo;
  usedTokens: number;
  tokenCounter: ContextStatus["tokenCounter"];
  usableTokens?: number;
  lastUsage?: TokenUsage;
  totalUsage: TokenUsage;
}): ContextStatus {
  const { model, info, usedTokens, tokenCounter, usableTokens, lastUsage, totalUsage } = opts;
  const ratio = usableTokens ? usedTokens / usableTokens : undefined;
  const usedPercentage =
    ratio !== undefined ? Math.min(100, Math.max(0, Math.round(ratio * 100))) : undefined;
  return {
    model,
    ...(info.contextWindow !== undefined ? { contextWindow: info.contextWindow } : {}),
    ...(info.maxInputTokens !== undefined ? { maxInputTokens: info.maxInputTokens } : {}),
    ...(info.maxOutputTokens !== undefined ? { maxOutputTokens: info.maxOutputTokens } : {}),
    ...(info.source ? { source: info.source } : {}),
    tokenCounter,
    usedTokens,
    ...(lastUsage
      ? {
          currentInputTokens: lastUsage.inputTokens,
          currentOutputTokens: lastUsage.outputTokens,
          currentCacheReadTokens: lastUsage.cacheReadTokens ?? 0,
          currentCacheWriteTokens: lastUsage.cacheWriteTokens ?? 0,
        }
      : {}),
    totalInputTokens: totalUsage.inputTokens,
    totalOutputTokens: totalUsage.outputTokens,
    totalCacheReadTokens: totalUsage.cacheReadTokens ?? 0,
    totalCacheWriteTokens: totalUsage.cacheWriteTokens ?? 0,
    ...(usableTokens !== undefined ? { usableTokens } : {}),
    ...(ratio !== undefined ? { ratio } : {}),
    ...(usedPercentage !== undefined ? { usedPercentage, remainingPercentage: 100 - usedPercentage } : {}),
  };
}

function serializePart(part: ContentPart): string {
  switch (part.type) {
    case "text":
      return truncate(part.text, 12_000);
    case "tool_call":
      return `tool_call ${part.name} ${truncate(JSON.stringify(part.arguments), 4_000)}`;
    case "tool_result":
      return `tool_result ${part.name} ${part.isError ? "(error) " : ""}${truncate(part.content, 8_000)}`;
    case "image":
      return `[image ${part.mimeType}, ${part.data.length} base64 chars omitted]`;
    case "reasoning":
      // Opaque provider state: nothing a summary could use.
      return "";
  }
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n[truncated ${text.length - max} chars during compaction]`;
}

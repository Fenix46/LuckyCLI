import type { HookResult } from "../hooks/types.js";
import type { VerificationResult } from "../workflow/types.js";

export type VerificationMode = "manual" | "after-edit" | "end-of-turn";

export const INTERRUPTED_MARKER = "[Request interrupted by user]";
export const MAX_STOP_HOOK_RUNS = 3;
export const PLAN_MODE_PROMPT = `# Plan mode
Plan mode is on. Do not edit files, run mutating commands, or change the workspace. Explore with read-only tools and read-only shell commands, resolve open questions with ask_user, then call present_plan. When the user accepts the plan, plan mode ends and you can implement its tasks. If they ask for changes, revise the plan and present it again.`;

/** How many times a transient provider failure is retried per step. */
export const MAX_TRANSIENT_RETRIES = 2;
/** Base backoff for transient retries; doubles per attempt (500ms, 1s). */
export const TRANSIENT_RETRY_BACKOFF_MS = 500;
// End-of-turn checks: at most this many per turn (a fix attempt each), each
// bounded in time, handing back this much of the failing output.
export const MAX_AUTO_CHECKS = 2;
export const AUTO_CHECK_TIMEOUT_MS = 5 * 60 * 1000;
export const AUTO_CHECK_OUTPUT_LINES = 40;
// Minimum spacing between tool_output events for one call.
export const OUTPUT_BATCH_MS = 100;
/** Consecutive identical tool-call failures before the turn gives up. */
export const MAX_REPEATED_TOOL_FAILURES = 3;
/** Smaller "windows" parsed from an error are more likely other numbers. */
const MIN_LEARNED_CONTEXT_WINDOW = 1_024;

export function formatVerificationResult(result: VerificationResult): string {
  if (result.checks.length === 0) return "Verification not run: no trusted checks found.";
  const checks = result.checks
    .map((check) => `${check.id}: ${check.status}${check.exitCode !== undefined && check.exitCode !== null ? ` (exit ${check.exitCode})` : ""}`)
    .join("\n");
  return `Automatic verification ${result.status}.\n${checks}`;
}

/**
 * Whether an error is an aborted-request signal. Covers the standard
 * DOMException "AbortError" plus the common shapes SDKs throw on cancellation.
 */
export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; message?: string; code?: string };
  if (e.name === "AbortError" || e.code === "ABORT_ERR") return true;
  return typeof e.message === "string" && /\baborted?\b/i.test(e.message);
}

/**
 * Whether a provider error is worth a transparent retry: throttling (429),
 * server-side (5xx) and network-level failures are usually transient, while
 * 4xx validation/auth errors are deterministic and must surface immediately.
 */
export function isTransientError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /(^|\D)(429|5\d\d)(\D|$)|timeout|timed out|econnreset|etimedout|eai_again|network error|temporarily unavailable|overloaded|rate limit/i.test(
    message,
  );
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Whether a provider error says the request exceeded the model's context.
 * Covers the wordings of OpenAI, OpenAI-compatible servers (vLLM, llama.cpp,
 * LM Studio, gateways), Anthropic and Gemini.
 */
export function isContextOverflowError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /context[_ ]length[_ ]exceeded|maximum context length|context window|exceeds? (the )?(available |maximum )?context|context size|prompt is too long|input is too long|too many (input |prompt )?tokens|reduce the length of the (messages|prompt)|input token count.*exceeds/i.test(
    message,
  );
}

/** The context window an overflow error states, when it states one. */
export function contextWindowFromError(err: unknown): number | undefined {
  const message = err instanceof Error ? err.message : String(err);
  const patterns = [
    /maximum context length is (\d+)/i,
    /context (?:length|size|window)(?: of| is|:)? (\d+)/i,
    /n_ctx(?:_slot)?["']?\s*[:=]\s*(\d+)/i,
    /> ?(\d+) (?:tokens )?maximum/i,
    /maximum (?:number of tokens allowed|input tokens?)(?: is)? \(?(\d+)/i,
  ];
  for (const pattern of patterns) {
    const value = Number(pattern.exec(message)?.[1]);
    if (Number.isFinite(value) && value >= MIN_LEARNED_CONTEXT_WINDOW) return value;
  }
  return undefined;
}

/** A hook's block reason, with a neutral fallback when it gave none. */
export function hookReason(result: HookResult): string {
  return result.reason?.trim() || "no reason given";
}

/** Wrap hook-provided text so the model can tell it apart from the user. */
export function hookContext(text: string): string {
  return `<hook-context>\n${text}\n</hook-context>`;
}

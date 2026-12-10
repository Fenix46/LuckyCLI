/**
 * Persistent on-disk chat sessions at ~/.luckycli/sessions/<id>.json.
 *
 * One JSON file per session keeps things simple and inspectable — no database.
 * A session holds the canonical message history plus enough metadata to list
 * and resume it. Files are written 0600 since transcripts can contain code and
 * other sensitive context.
 *
 * Inspired by opencode's session model, pared down to luckycli's flat-file style.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { luckyHomeDir } from "../config/paths.js";
import { join, resolve } from "node:path";
import type { Message, ProviderId, TokenUsage } from "../providers/types.js";
import { CheckpointSchema, type Checkpoint } from "../workflow/types.js";

const SESSION_ID_RE = /^ses_[a-z0-9]+_[a-z0-9]+$/;

/** Listing-friendly summary of a session, without the message payload. */
export interface SessionMeta {
  id: string;
  title?: string;
  provider: ProviderId;
  model: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  /** Project directory the session ran in; absent on sessions saved before 0.7. */
  cwd?: string;
}

/** A full persisted session. */
export interface Session {
  id: string;
  title?: string;
  provider: ProviderId;
  model: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  /**
   * Project directory the session ran in, so sessions can be listed and
   * resumed per project. Absent on sessions saved before it was recorded.
   */
  cwd?: string;
  /** Optional for backwards compatibility with sessions saved before checkpoints. */
  checkpoints?: Checkpoint[];
  /** Cumulative provider usage, optional for backwards compatibility. */
  usage?: TokenUsage;
  /** Number of transient provider retries across the session. */
  retryCount?: number;
  /**
   * The exact system prompt the session last ran with. Resuming soon after
   * with the same one keeps the request prefix byte-identical, so the
   * provider's prompt cache (if still alive) is read instead of re-written.
   */
  systemPrompt?: string;
  /** The conversation's prompt-cache routing key (see AgentConfig.promptCacheKey). */
  promptCacheKey?: string;
  /** The session this one was forked from, when it is a branch. */
  forkedFrom?: string;
}

/**
 * How long after its last save a session's stored system prompt is reused on
 * resume. Provider prompt caches live minutes to about an hour; past that
 * there is nothing to keep warm, so a freshly composed prompt (current date,
 * git state, project memory) is the better choice.
 */
export const RESUME_CACHE_WINDOW_MS = 60 * 60 * 1000;

/** What a resumed agent should reuse to hit the provider's prompt cache. */
export interface ResumeCacheHints {
  systemPrompt?: string;
  promptCacheKey?: string;
}

/**
 * Cache hints for resuming `session` on `provider`/`model`. The cache key is
 * always kept (it only routes requests); the stored system prompt only when
 * the session was saved recently on the same provider and model, since a
 * different model never shares the cache anyway.
 */
export function resumeCacheHints(
  session: Pick<Session, "provider" | "model" | "updatedAt" | "systemPrompt" | "promptCacheKey">,
  provider: string,
  model: string,
  now = Date.now(),
): ResumeCacheHints {
  const fresh =
    session.provider === provider &&
    session.model === model &&
    now - session.updatedAt <= RESUME_CACHE_WINDOW_MS;
  return {
    ...(session.promptCacheKey ? { promptCacheKey: session.promptCacheKey } : {}),
    ...(fresh && session.systemPrompt ? { systemPrompt: session.systemPrompt } : {}),
  };
}

export function sessionsDirPath(): string {
  return join(luckyHomeDir(), "sessions");
}

export function sessionFilePath(id: string): string {
  assertValidSessionId(id);
  return join(sessionsDirPath(), `${id}.json`);
}

export function isValidSessionId(id: string): boolean {
  return SESSION_ID_RE.test(id);
}

function assertValidSessionId(id: string): void {
  if (!isValidSessionId(id)) {
    throw new Error("Invalid session id.");
  }
}

export interface ForkSessionOptions {
  /** Keep only the first N messages (a branch point); defaults to the whole session. */
  throughMessageCount?: number;
  /** Title for the fork; defaults to the source title + " (fork)". */
  title?: string;
}

/**
 * Copy a session into a new one. The fork keeps the provider, model, cwd and
 * system prompt, but gets a fresh id, creation time and prompt-cache routing
 * key; checkpoints and usage are not copied (the fork starts its own history
 * from the chosen branch point).
 *
 * Throws on an out-of-range branch point so a caller cannot silently fork an
 * empty or truncated-away conversation.
 */
export function forkSession(
  sourceId: string,
  options: ForkSessionOptions = {},
): Session | undefined {
  const source = loadSession(sourceId);
  if (!source) return undefined;
  const total = source.messages.length;
  const count = options.throughMessageCount ?? total;
  if (!Number.isInteger(count) || count < 1 || count > total) {
    throw new Error(`Fork point must be between 1 and ${total} messages.`);
  }
  const now = Date.now();
  const id = createSessionId();
  const title = options.title ?? `${source.title ?? "Session"} (fork)`;
  const fork: Session = {
    id,
    title,
    provider: source.provider,
    model: source.model,
    createdAt: now,
    updatedAt: now,
    messages: structuredClone(source.messages.slice(0, count)),
    ...(source.cwd ? { cwd: source.cwd } : {}),
    ...(source.systemPrompt ? { systemPrompt: source.systemPrompt } : {}),
    forkedFrom: source.id,
  };
  saveSession(fork);
  return fork;
}

/** A short, time-sortable, collision-resistant session id. */
export function createSessionId(): string {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `ses_${time}_${rand}`;
}

/** First line of the first user message, trimmed for use as a session title. */
export function deriveTitle(messages: Message[]): string | undefined {
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return undefined;
  const text = firstUser.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

export function saveSession(session: Session): void {
  assertValidSessionId(session.id);
  mkdirSync(sessionsDirPath(), { recursive: true });
  const file = sessionFilePath(session.id);
  const tmp = join(
    sessionsDirPath(),
    `.${session.id}.${process.pid}.${Date.now()}.tmp`,
  );
  writeFileSync(tmp, `${JSON.stringify(session, null, 2)}\n`, "utf8");
  try {
    chmodSync(tmp, 0o600);
  } catch {
    // best-effort on platforms without POSIX permissions
  }
  renameSync(tmp, file);
}

export function loadSession(id: string): Session | undefined {
  try {
    if (!isValidSessionId(id)) return undefined;
    const file = sessionFilePath(id);
    if (!existsSync(file)) return undefined;
    return JSON.parse(readFileSync(file, "utf8")) as Session;
  } catch {
    return undefined;
  }
}

/**
 * Canonical form of a project directory, used to match sessions to the
 * project they belong to: resolved and with symlinks followed, so the same
 * folder reached two ways is still one project.
 */
function sessionProjectKey(cwd: string): string {
  const absolute = resolve(cwd);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

export interface SessionFilter {
  /** Only sessions that ran in this project directory. */
  cwd?: string;
}

/**
 * Saved sessions as metadata, most recently updated first. With a `cwd`
 * filter, only that project's sessions; sessions saved before the project
 * was recorded belong to no project and appear only in the unfiltered list.
 */
export function listSessions(filter: SessionFilter = {}): SessionMeta[] {
  const project = filter.cwd !== undefined ? sessionProjectKey(filter.cwd) : undefined;
  const dir = sessionsDirPath();
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return [];
  }

  const metas: SessionMeta[] = [];
  for (const name of files) {
    if (!name.endsWith(".json")) continue;
    const fileId = name.slice(0, -".json".length);
    if (!isValidSessionId(fileId)) continue;
    try {
      const session = JSON.parse(
        readFileSync(join(dir, name), "utf8"),
      ) as Session;
      if (session.id !== fileId || !isValidSessionId(session.id)) continue;
      if (project !== undefined && (!session.cwd || sessionProjectKey(session.cwd) !== project)) continue;
      metas.push({
        id: session.id,
        ...(session.title ? { title: session.title } : {}),
        provider: session.provider,
        model: session.model,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        messageCount: session.messages?.length ?? 0,
        ...(session.cwd ? { cwd: session.cwd } : {}),
      });
    } catch {
      // skip corrupt files
    }
  }

  return metas.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Metadata for the most recently updated session (optionally per project), if any. */
export function latestSession(filter: SessionFilter = {}): SessionMeta | undefined {
  return listSessions(filter)[0];
}

export function deleteSession(id: string): boolean {
  try {
    if (!isValidSessionId(id)) return false;
    const file = sessionFilePath(id);
    if (!existsSync(file)) return false;
    rmSync(file);
    return true;
  } catch {
    return false;
  }
}

/** Attach or replace a checkpoint in a persisted session. */
export function attachSessionCheckpoint(
  sessionId: string,
  checkpoint: Checkpoint,
): boolean {
  const session = loadSession(sessionId);
  if (!session) return false;
  CheckpointSchema.parse(checkpoint);
  if (checkpoint.sessionId !== sessionId) {
    throw new Error("Checkpoint does not belong to the session.");
  }
  const checkpoints = session.checkpoints ? [...session.checkpoints] : [];
  const index = checkpoints.findIndex((entry) => entry.id === checkpoint.id);
  if (index === -1) checkpoints.push(checkpoint);
  else checkpoints[index] = checkpoint;
  session.checkpoints = checkpoints;
  session.updatedAt = Date.now();
  saveSession(session);
  return true;
}

/** List valid checkpoints for a session, newest first. Corrupt entries are skipped. */
export function listSessionCheckpoints(sessionId: string): Checkpoint[] {
  const session = loadSession(sessionId);
  if (!session?.checkpoints) return [];
  return session.checkpoints
    .flatMap((entry) => {
      const parsed = CheckpointSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Load one checkpoint and report corruption instead of silently restoring it. */
export function getSessionCheckpoint(
  sessionId: string,
  checkpointId: string,
): Checkpoint | undefined {
  const session = loadSession(sessionId);
  const entry = session?.checkpoints?.find((checkpoint) => checkpoint.id === checkpointId);
  if (!entry) return undefined;
  return CheckpointSchema.parse(entry);
}

/** Remove one checkpoint reference from a persisted session. */
export function removeSessionCheckpoint(
  sessionId: string,
  checkpointId: string,
): boolean {
  const session = loadSession(sessionId);
  if (!session?.checkpoints) return false;
  const checkpoints = session.checkpoints.filter((checkpoint) => checkpoint.id !== checkpointId);
  if (checkpoints.length === session.checkpoints.length) return false;
  session.checkpoints = checkpoints;
  session.updatedAt = Date.now();
  saveSession(session);
  return true;
}

import { useCallback, useRef } from "react";
import {
  type Agent,
  type ContextStatus,
  type McpManager,
  type Message,
  type ProviderId,
  type Session,
  createSessionId,
  createWorktree,
  deriveTitle,
  listWorktrees,
  removeWorktree,
  saveSession,
} from "@luckycli/core";
import { browserStatus } from "../../browser/install.js";
import { messagesToItems, type Item } from "../lib/items.js";

export interface UseSessionActionsOptions {
  agent: Agent;
  provider: ProviderId;
  model: string;
  resumed?: Session;
  mcpManager?: McpManager;
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
  setContextStatus: React.Dispatch<React.SetStateAction<ContextStatus | null>>;
  onForkSession: (messages: Message[]) => Promise<void> | void;
  onSwitchWorktree: (cwd: string) => Promise<void> | void;
}

/**
 * Session-level imperative actions for the TUI: persisting and forking
 * sessions, entering/exiting Lucky git worktrees, and inspecting the native
 * Chrome browser bridge.
 */
export function useSessionActions({
  agent,
  provider,
  model,
  resumed,
  mcpManager,
  setItems,
  setContextStatus,
  onForkSession,
  onSwitchWorktree,
}: UseSessionActionsOptions) {
  const sessionIdRef = useRef<string | null>(resumed?.id ?? null);
  const sessionCreatedAtRef = useRef<number>(resumed?.createdAt ?? Date.now());
  const baseCwdRef = useRef<string | null>(null);
  const worktreePathRef = useRef<string | null>(null);

  const persistSession = useCallback(() => {
    const messages = [...agent.messages];
    if (messages.length === 0) return;
    if (!sessionIdRef.current) sessionIdRef.current = createSessionId();
    const title = deriveTitle(messages);
    try {
      saveSession({
        id: sessionIdRef.current,
        ...(title ? { title } : {}),
        provider,
        model,
        createdAt: sessionCreatedAtRef.current,
        updatedAt: Date.now(),
        cwd: agent.workingDirectory,
        messages,
        usage: agent.totalTokenUsage,
        retryCount: agent.totalRetryCount,
        ...(agent.systemPrompt !== undefined ? { systemPrompt: agent.systemPrompt } : {}),
        promptCacheKey: agent.cacheKey,
      });
    } catch {
      // persistence is best-effort; never break the session over a write error
    }
  }, [agent, provider, model]);

  const forkSession = useCallback(
    async (throughMessageCount?: number) => {
      const source = agent.messages;
      const count = throughMessageCount ?? source.length;
      if (!Number.isInteger(count) || count < 1 || count > source.length) {
        setItems((prev) => [
          ...prev,
          {
            kind: "error",
            text: `Fork point must be between 1 and ${source.length} messages.`,
          },
        ]);
        return;
      }
      const messages = structuredClone(source.slice(0, count));
      const id = createSessionId();
      const now = Date.now();
      const title = deriveTitle(messages);
      sessionIdRef.current = id;
      sessionCreatedAtRef.current = now;
      setContextStatus(null);
      setItems([{ kind: "intro" }, ...messagesToItems(messages)]);
      try {
        saveSession({
          id,
          ...(title ? { title } : {}),
          provider,
          model,
          createdAt: now,
          updatedAt: now,
          cwd: agent.workingDirectory,
          messages,
          ...(agent.systemPrompt !== undefined ? { systemPrompt: agent.systemPrompt } : {}),
        });
      } catch {
        // A read-only config must not fail the branch itself.
      }
      try {
        await onForkSession(messages);
      } catch (error) {
        setItems((prev) => [
          ...prev,
          {
            kind: "error",
            text: `Fork failed: ${error instanceof Error ? error.message : String(error)}`,
          },
        ]);
        return;
      }
      setItems((prev) => [
        ...prev,
        { kind: "notice", tone: "info", text: `Forked into session ${id}.` },
      ]);
    },
    [agent, provider, model, onForkSession, setItems, setContextStatus],
  );

  const worktreeSession = useCallback(
    async (action: "enter" | "exit" | "list", name?: string) => {
      try {
        if (action === "list") {
          const entries = await listWorktrees(agent.workingDirectory);
          setItems((prev) => [
            ...prev,
            {
              kind: "command",
              title: "Worktrees",
              rows: entries.map((entry) => ({
                label: entry.current ? "current" : entry.branch ?? "detached",
                value: entry.path,
              })),
            },
          ]);
          return;
        }
        if (action === "enter") {
          if (worktreePathRef.current) {
            setItems((prev) => [
              ...prev,
              { kind: "error", text: "Already in a Lucky worktree; /worktree exit first." },
            ]);
            return;
          }
          const created = await createWorktree(agent.workingDirectory, name);
          baseCwdRef.current = agent.workingDirectory;
          worktreePathRef.current = created.path;
          await onSwitchWorktree(created.path);
          setItems((prev) => [
            ...prev,
            {
              kind: "notice",
              tone: "info",
              text: `Entered worktree ${created.path}${created.branch ? ` (${created.branch})` : ""}.`,
            },
          ]);
          return;
        }
        const path = worktreePathRef.current;
        const base = baseCwdRef.current;
        if (!path || !base) {
          setItems((prev) => [
            ...prev,
            { kind: "error", text: "Not in a Lucky worktree entered this session." },
          ]);
          return;
        }
        await removeWorktree(agent.workingDirectory, path);
        worktreePathRef.current = null;
        baseCwdRef.current = null;
        await onSwitchWorktree(base);
        setItems((prev) => [
          ...prev,
          { kind: "notice", tone: "info", text: `Left the worktree; back in ${base}.` },
        ]);
      } catch (error) {
        setItems((prev) => [
          ...prev,
          {
            kind: "error",
            text: `Worktree ${action} failed: ${error instanceof Error ? error.message : String(error)}`,
          },
        ]);
      }
    },
    [agent, onSwitchWorktree, setItems],
  );

  const showBrowserInfo = useCallback(async () => {
    try {
      const status = await browserStatus();
      const bridge = mcpManager?.status()["lucky_browser"];
      const tools = mcpManager?.toolCount("lucky_browser") ?? 0;
      const installed = status.hosts.filter((host) => host.manifestPresent);
      const socket = status.sockets[0];
      const bridgeState =
        bridge?.status === "connected"
          ? `connected · ${tools} tool${tools === 1 ? "" : "s"}`
          : bridge?.status === "failed"
            ? `failed · ${bridge.error}`
            : (bridge?.status ?? "not connected");
      setItems((prev) => [
        ...prev,
        {
          kind: "command",
          title: "Lucky browser bridge",
          rows: [
            { label: "host", value: status.wrapperPresent ? "installed" : "missing" },
            {
              label: "browsers",
              value: installed.length > 0 ? installed.map((host) => host.target.name).join(", ") : "no manifest",
            },
            { label: "socket", value: socket ?? "none" },
            { label: "mcp", value: bridgeState },
          ],
        },
        {
          kind: "notice",
          tone: "info",
          text:
            installed.length === 0
              ? "Run `lucky browser install`, then reload the Lucky extension from chrome://extensions."
              : !socket
                ? "Host installed. Open Chrome and reload the Lucky extension so Chrome starts the native host."
                : bridge?.status === "connected"
                  ? "Browser tools are available as mcp__lucky_browser__*."
                  : "Native host is running; reload the Lucky extension if the bridge stays disconnected.",
        },
      ]);
    } catch (error) {
      setItems((prev) => [
        ...prev,
        {
          kind: "error",
          text: `Could not read the browser bridge status: ${error instanceof Error ? error.message : String(error)}`,
        },
      ]);
    }
  }, [mcpManager, setItems]);

  return {
    sessionIdRef,
    persistSession,
    forkSession,
    worktreeSession,
    showBrowserInfo,
  };
}

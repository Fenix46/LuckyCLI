import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Root directory for LuckyCLI user state (config, sessions, tasks, agents,
 * skills, MCP auth/cache). Honors `LUCKY_HOME` when set so tests, CI, and
 * isolated profiles never touch the user's real `~/.luckycli`.
 */
export function luckyHomeDir(): string {
  const override = process.env.LUCKY_HOME?.trim();
  return override ? override : join(homedir(), ".luckycli");
}

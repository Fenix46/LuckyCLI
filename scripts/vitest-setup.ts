import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Isolate every Vitest worker from the developer's real home directory so unit
 * tests never read or mutate `~/.luckycli` (config, sessions, tasks, agents).
 *
 * We override `HOME` / `USERPROFILE` rather than `LUCKY_HOME` so tests that
 * explicitly mock `os.homedir()` or override `HOME` / `LUCKY_HOME` keep full
 * precedence.
 */
const fakeHome = mkdtempSync(join(tmpdir(), "lucky-test-home-"));
process.env.HOME = fakeHome;
process.env.USERPROFILE = fakeHome;
delete process.env.LUCKY_HOME;

process.once("exit", () => {
  try {
    rmSync(fakeHome, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
});

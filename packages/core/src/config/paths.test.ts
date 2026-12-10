import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { luckyHomeDir } from "./paths.js";

describe("luckyHomeDir", () => {
  const original = process.env.LUCKY_HOME;

  afterEach(() => {
    if (original === undefined) delete process.env.LUCKY_HOME;
    else process.env.LUCKY_HOME = original;
  });

  it("defaults to ~/.luckycli when LUCKY_HOME is unset or blank", () => {
    delete process.env.LUCKY_HOME;
    expect(luckyHomeDir()).toBe(join(homedir(), ".luckycli"));

    process.env.LUCKY_HOME = "   ";
    expect(luckyHomeDir()).toBe(join(homedir(), ".luckycli"));
  });

  it("uses LUCKY_HOME when set", () => {
    process.env.LUCKY_HOME = "/tmp/custom-lucky-home";
    expect(luckyHomeDir()).toBe("/tmp/custom-lucky-home");
  });
});

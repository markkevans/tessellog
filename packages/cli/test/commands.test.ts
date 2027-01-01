import { describe, expect, it } from "vitest";
import { tessellog, withFolder } from "./run.js";

const COMMANDS = ["keygen", "append", "serve", "witness", "mirror", "monitor", "verify", "fsck", "proof", "audit", "release"] as const;

describe("finding your way around the tessellog command", () => {
  it("lists its commands, and exits 3, when run without one", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog([], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err.join("\n")).toMatch(/^usage: tessellog <command>/);
      COMMANDS.forEach((command) => expect(ran.err.join("\n")).toContain(`  ${command} `));
    }));

  it("lists its commands, and exits 0, when asked for help", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["--help"], { cwd });
      expect(ran.code).toBe(0);
      expect(ran.out.join("\n")).toMatch(/^usage: tessellog <command>/);
    }));

  it("refuses a command it doesn't know, and lists the commands there are", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["frobnicate"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe("unknown command: frobnicate");
      expect(ran.err[1]).toMatch(/^usage: tessellog <command>/);
    }));

  it.each(COMMANDS)("explains how to use %s, and exits 3, when it is missing what it needs", (command) =>
    withFolder(async (cwd) => {
      const ran = await tessellog([command], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err.join("\n")).toMatch(new RegExp(`^usage: tessellog ${command} `));
    }));

  it.each(COMMANDS)("explains how to use %s, and exits 0, when asked for help", (command) =>
    withFolder(async (cwd) => {
      const ran = await tessellog([command, "--help"], { cwd });
      expect(ran.code).toBe(0);
      expect(ran.out.join("\n")).toMatch(new RegExp(`^usage: tessellog ${command} `));
    }));

  it("refuses an option it doesn't know", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["keygen", "--name", "x", "--out", "k", "--colour"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^cannot run: Unknown option '--colour'/);
    }));
});

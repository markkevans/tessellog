import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogClient } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { runSnippet } from "./fixtures/scripts.js";

const inNewFolder = async (test: (folder: string) => Promise<void>): Promise<void> => {
  const folder = await mkdtemp(join(tmpdir(), "docs-quickstart-"));
  try {
    await test(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

describe("the quickstart", () => {
  it("writes a key pair, keeping the private key to its owner and printing the public one", () =>
    inNewFolder(async (cwd) => {
      const generated = await runSnippet("quickstart/keygen.ts", { cwd });
      const verifierKey = (await readFile(join(cwd, "my-log.pub"), "utf8")).trim();
      expect(generated).toEqual({ code: 0, stdout: `verifier key: ${verifierKey}\n`, stderr: "" });
      expect(verifierKey).toMatch(/^example\.com\/my-log\+[0-9a-f]{8}\+/);
      expect((await stat(join(cwd, "my-log.key"))).mode & 0o777).toBe(0o600);
    }));

  it("refuses to overwrite a key that is already there", () =>
    inNewFolder(async (cwd) => {
      await runSnippet("quickstart/keygen.ts", { cwd });
      const key = await readFile(join(cwd, "my-log.key"), "utf8");
      const again = await runSnippet("quickstart/keygen.ts", { cwd });
      expect({ failed: again.code !== 0, exists: again.stderr.includes("EEXIST") }).toEqual({ failed: true, exists: true });
      expect(await readFile(join(cwd, "my-log.key"), "utf8")).toBe(key);
    }));

  it("adds three entries to a POSIX log that a client verifies with the key's public half", () =>
    inNewFolder(async (cwd) => {
      await runSnippet("quickstart/keygen.ts", { cwd });
      expect(await runSnippet("quickstart/posix-log.ts", { cwd })).toEqual({ code: 0, stdout: "[ 0n, 1n, 2n ]\n", stderr: "" });
      const client = createLogClient({
        fetcher: createFileFetcher({ root: join(cwd, "my-log") }),
        logVerifier: verifierFromKey(await readFile(join(cwd, "my-log.pub"), "utf8")),
      });
      const verified = await client.verifyEntry({ entry: new TextEncoder().encode("second"), index: 1n });
      expect(verified.ok && verified.value.size).toBe(3n);
    }));
});

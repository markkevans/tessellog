import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXIT_CODES, runDemo, runVerifyCommand } from "../src/index.js";

const DEMO_TIMEOUT_MS = 30_000;

const withDirectory = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-release-demo-"));
  try {
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

describe("the release transparency demo", () => {
  it(
    "publishes a witnessed release, catches tampered and unlogged downloads, and alerts on a stolen key",
    () =>
      withDirectory(async (root) => {
        const result = await runDemo({ root });
        expect(result.installs).toEqual([
          { scenario: "the real release, as downloaded", verdict: "verified" },
          { scenario: "a download altered on a compromised mirror", verdict: "failed" },
          { scenario: "a release signed with a stolen key but kept out of the log", verdict: "failed" },
          { scenario: "a policy that also requires a witness who never saw the log", verdict: "incomplete" },
        ]);
        expect(result.alerts).toEqual([
          "example.com/widget 1.2.1 (log index 1) is signed with your release key, but you did not publish it",
        ]);
        const read = (name: string): Promise<string> => readFile(join(root, name), "utf8");
        expect(
          await runVerifyCommand({
            artifactName: "widget-1.2.0.tar.gz",
            artifact: new Uint8Array(await readFile(join(root, "downloads", "widget-1.2.0.tar.gz"))),
            manifest: await read("downloads/widget-1.2.0.manifest"),
            proof: new Uint8Array(await readFile(join(root, "downloads", "widget-1.2.0.tlog-proof"))),
            publisherKey: (await read("releases.pub")).trim(),
            logKey: (await read("log.pub")).trim(),
            policy: await read("witnesses.policy"),
          }),
        ).toEqual(expect.objectContaining({ exitCode: EXIT_CODES.verified }));
      }),
    DEMO_TIMEOUT_MS,
  );

  it("refuses a log name that cannot be a key name", () =>
    withDirectory(async (root) => {
      await expect(runDemo({ root, origin: "releases example" })).rejects.toThrow('invalid key name "releases example"');
    }));
});

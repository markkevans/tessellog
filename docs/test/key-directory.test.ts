import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { generateNoteKey, signerFromKey } from "@tessellog/core";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";
import { describe, expect, it } from "vitest";

const docs = fileURLToPath(new URL("..", import.meta.url));
const tsx = join(docs, "node_modules", ".bin", "tsx");
const watchScript = join(docs, "snippets", "key-directory", "watch.ts");
const publishScript = join(docs, "snippets", "key-directory", "publish.ts");

type Run = { readonly code: number; readonly stdout: string; readonly stderr: string };

const run = (cwd: string, directory: string, args: readonly string[], script = watchScript): Promise<Run> =>
  new Promise((resolve) => {
    execFile(tsx, [script, ...args], { cwd, env: { ...process.env, DIRECTORY_URL: directory } }, (error, stdout, stderr) => {
      resolve({ code: typeof error?.code === "number" ? error.code : 0, stdout, stderr });
    });
  });

type Directory = { readonly folder: string; readonly url: string; readonly add: (entry: string) => Promise<void> };

const withDirectory = async (test: (directory: Directory) => Promise<void>): Promise<void> => {
  const keys = generateNoteKey({ name: "keys.acme.example" });
  if (!keys.ok) throw new Error(keys.error);
  const folder = await mkdtemp(join(tmpdir(), "key-directory-"));
  await writeFile(join(folder, "directory.pub"), keys.value.verifierKey);
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: signerFromKey(keys.value.signerKey),
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
  });
  const server = await serveNode({ handler: createLogHandler({ appender }), port: 0, host: "127.0.0.1", onError: console.error });
  const add = async (entry: string): Promise<void> => {
    const { index } = await appender.add(new TextEncoder().encode(entry));
    await appender.awaitPublication(index);
  };
  try {
    await test({ folder, url: server.url, add });
  } finally {
    await server.close();
    await appender.shutdown();
    await rm(folder, { recursive: true, force: true });
  }
};

describe("the key directory guide's watcher", () => {
  it("skips an entry that isn't JSON and still raises the alert for a key that isn't Alice's", () =>
    withDirectory(async ({ folder, url, add }) => {
      await writeFile(join(folder, "alice.pub"), "alice+00000001+alices-key\n");
      await add("hello");
      await add(JSON.stringify({ key: "alice+00000002+mallorys-key", published: "2026-12-28T00:00:00.000Z", user: "alice" }));
      const watched = await run(folder, url, ["alice", "alice.pub"]);
      expect(watched).toEqual({
        code: 1,
        stdout: "checked 2 new entries, up to size 2\n",
        stderr: "ALERT: entry 1 publishes a key for alice that isn't yours: alice+00000002+mallorys-key\n",
      });
    }), 30_000);
});

describe("the key directory guide's publisher", () => {
  it("publishes a user's key, keeps the entry it sent, and the watcher then finds nothing wrong", () =>
    withDirectory(async ({ folder, url }) => {
      await writeFile(join(folder, "alice.pub"), "alice+00000001+alices-key\n");
      const published = await run(folder, url, ["alice", "alice.pub"], publishScript);
      expect(published).toEqual({ code: 0, stdout: "published alice's key at index 0, saved as alice-0.json\n", stderr: "" });
      const saved: unknown = JSON.parse(await readFile(join(folder, "alice-0.json"), "utf8"));
      expect(saved).toEqual({ key: "alice+00000001+alices-key", published: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), user: "alice" });
      expect(await run(folder, url, ["alice", "alice.pub"])).toEqual({ code: 0, stdout: "checked 1 new entries, up to size 1\n", stderr: "" });
    }), 30_000);
});

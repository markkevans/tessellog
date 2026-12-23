import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { parsePolicy, verifierFromKey, type Policy } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { logKeys, started, succeeded, tessellog, withFolder, type Running } from "./run.js";

const FAST = ["--checkpoint-interval-ms", "50", "--port", "0"];

const witnessKey = async (cwd: string): Promise<string> => {
  const ran = succeeded(await tessellog(["keygen", "--name", "witness.example", "--out", "witness"], { cwd }));
  return (ran.out.find((line) => line.startsWith("as a witness:")) ?? "").replace("as a witness:", "").trim();
};

const startWitness = (cwd: string): Promise<Running> =>
  started(["witness", "--storage-dir", "witness-state", "--cosigner-key", "witness.key", "--log", "log.pub", "--port", "0"], {
    cwd,
  });

const policyFor = (key: string, url?: string): Policy => {
  const parsed = parsePolicy(`witness W ${key}${url === undefined ? "" : ` ${url}`}\nquorum W\n`);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

const writePolicy = (cwd: string, key: string, url: string) =>
  writeFile(join(cwd, "witnesses.policy"), `witness W ${key} ${url}\nquorum W\n`);

const add = async (url: string, text: string): Promise<Response> =>
  fetch(new URL("add", url), { method: "POST", body: text });

const logVerifier = async (cwd: string) => verifierFromKey(await readFile(join(cwd, "log.pub"), "utf8"));

describe("running a log over HTTP", () => {
  it("adds entries and serves a log that a client can check over HTTP", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const log = await started(["serve", "--storage-dir", "my-log", "--private-key", "log.key", ...FAST], { cwd });
      try {
        expect(log.out[0]).toBe(`serving example.com/log at ${log.url}`);
        expect(await (await add(log.url, "a")).text()).toBe("0\n");
        expect(await (await add(log.url, "b")).text()).toBe("1\n");
        const client = createLogClient({ fetcher: createHttpFetcher({ baseUrl: log.url }), logVerifier: await logVerifier(cwd) });
        expect((await client.verifyEntry({ entry: new TextEncoder().encode("b"), index: 1n })).ok).toBe(true);
      } finally {
        expect(await log.stop()).toBe(0);
      }
    }));

  it("reports problems in the background, such as a witness it can't reach, and keeps running", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await witnessKey(cwd);
      await writePolicy(cwd, key, "http://127.0.0.1:1/");
      const log = await started(
        ["serve", "--storage-dir", "my-log", "--private-key", "log.key", "--witness-policy", "witnesses.policy", ...FAST],
        { cwd },
      );
      await vi.waitFor(() => expect(log.err[0]).toMatch(/^error: Error: witness policy not satisfied/), { timeout: 5_000 });
      expect(await log.stop()).toBe(0);
    }));

  it("keeps the log in its folder across restarts", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const args = ["serve", "--storage-dir", "my-log", "--private-key", "log.key", ...FAST];
      const first = await started(args, { cwd });
      await add(first.url, "a");
      await first.stop();
      const second = await started(args, { cwd });
      try {
        expect(await (await add(second.url, "b")).text()).toBe("1\n");
      } finally {
        await second.stop();
      }
    }));
});

describe("running a witness", () => {
  it("countersigns a log served with a witness policy, so clients requiring the witness accept it", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await witnessKey(cwd);
      const witness = await startWitness(cwd);
      await writePolicy(cwd, key, witness.url);
      const log = await started(
        ["serve", "--storage-dir", "my-log", "--private-key", "log.key", "--witness-policy", "witnesses.policy", ...FAST],
        { cwd },
      );
      try {
        expect(witness.out[0]).toBe(`witness.example is witnessing example.com/log at ${witness.url}`);
        expect((await add(log.url, "a")).status).toBe(200);
        const client = createLogClient({
          fetcher: createHttpFetcher({ baseUrl: log.url }),
          logVerifier: await logVerifier(cwd),
          witnessPolicy: policyFor(key),
        });
        expect((await client.verifyEntry({ entry: new TextEncoder().encode("a"), index: 0n })).ok).toBe(true);
      } finally {
        await log.stop();
        await witness.stop();
      }
    }));

  it("countersigns a log built with append and a witness policy", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await witnessKey(cwd);
      const witness = await startWitness(cwd);
      try {
        await writePolicy(cwd, key, witness.url);
        await writeFile(join(cwd, "a.txt"), "first\n");
        succeeded(
          await tessellog(
            ["append", "--storage-dir", "my-log", "--private-key", "log.key", "--witness-policy", "witnesses.policy", "a.txt"],
            { cwd },
          ),
        );
        const client = createLogClient({
          fetcher: createFileFetcher({ root: join(cwd, "my-log") }),
          logVerifier: await logVerifier(cwd),
          witnessPolicy: policyFor(key),
        });
        expect((await client.latestCheckpoint()).ok).toBe(true);
      } finally {
        await witness.stop();
      }
    }));

  it("remembers the latest checkpoint of each log across restarts", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await witnessKey(cwd);
      const first = await startWitness(cwd);
      await writePolicy(cwd, key, first.url);
      await writeFile(join(cwd, "a.txt"), "first\n");
      succeeded(
        await tessellog(
          ["append", "--storage-dir", "my-log", "--private-key", "log.key", "--witness-policy", "witnesses.policy", "a.txt"],
          { cwd },
        ),
      );
      await first.stop();
      const restarted = await startWitness(cwd);
      try {
        const signed = await readFile(join(cwd, "my-log", "checkpoint"), "utf8");
        const replayed = await fetch(new URL("add-checkpoint", restarted.url), { method: "POST", body: `old 0\n\n${signed}` });
        expect(replayed.status).toBe(409);
        expect(await replayed.text()).toBe("1\n");
      } finally {
        await restarted.stop();
      }
    }));

  it("refuses to share its folder with a witness that is already running", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await witnessKey(cwd);
      const running = await startWitness(cwd);
      try {
        const second = await tessellog(
          ["witness", "--storage-dir", "witness-state", "--cosigner-key", "witness.key", "--log", "log.pub", "--port", "0"],
          { cwd },
        );
        expect(second.code).toBe(3);
        expect(second.err[0]).toMatch(/cannot lock witness directory/);
      } finally {
        await running.stop();
      }
    }));

  it("answers 404 off the add-checkpoint path", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await witnessKey(cwd);
      const running = await startWitness(cwd);
      try {
        expect((await fetch(new URL("elsewhere", running.url))).status).toBe(404);
      } finally {
        await running.stop();
      }
    }));

  it("refuses a log key that is neither a key nor a file holding one", () =>
    withFolder(async (cwd) => {
      await witnessKey(cwd);
      const ran = await tessellog(
        ["witness", "--storage-dir", "witness-state", "--cosigner-key", "witness.key", "--log", "missing.pub"],
        { cwd },
      );
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe("cannot run: missing.pub is neither a verifier key nor a file holding one");
    }));

  it("refuses a file that doesn't hold a verifier key", () =>
    withFolder(async (cwd) => {
      await witnessKey(cwd);
      await writeFile(join(cwd, "log.pub"), "nope\n");
      const ran = await tessellog(
        ["witness", "--storage-dir", "witness-state", "--cosigner-key", "witness.key", "--log", "log.pub"],
        { cwd },
      );
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe(`cannot run: invalid verifier key in ${join(cwd, "log.pub")}: malformed key nope`);
    }));

  it("refuses a witness key it can't use", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await writeFile(join(cwd, "witness.key"), "nope\n");
      const ran = await tessellog(
        ["witness", "--storage-dir", "witness-state", "--cosigner-key", "witness.key", "--log", "log.pub"],
        { cwd },
      );
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe(
        `cannot run: invalid witness key in ${join(cwd, "witness.key")}: signer key must start with PRIVATE+KEY+`,
      );
    }));
});

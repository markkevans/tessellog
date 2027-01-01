import { access, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { formatCheckpoint, leafHash, openNote, parseCosignerVerifierKey, parsePolicy, rootHash, signerFromKey, signNote, verifierFromKey, type Policy } from "@tessellog/core";
import { parseSubtreeVerifierKey, subtreeConsistencyProof } from "@tessellog/core/experimental";
import { createWitnessClient } from "@tessellog/witness";
import { createSubtreeSigningClient } from "@tessellog/witness/experimental";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { cosignerKey, logKeys, started, succeeded, tessellog, withFolder, type Running } from "./run.js";

const FAST = ["--checkpoint-interval-ms", "50", "--port", "0"];

const witnessKey = (cwd: string): Promise<string> => cosignerKey(cwd, "witness.example", "witness");

const startWitness = (cwd: string): Promise<Running> =>
  started(["witness", "--storage-dir", "witness-state", "--cosigner-key", "witness.key", "--log", "log.pub", "--port", "0"], {
    cwd,
  });

const policyFor = (key: string): Policy => {
  const parsed = parsePolicy(`witness W ${key}\nquorum W\n`);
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
      await vi.waitFor(() => expect(log.err[0]).toMatch(/^error: witness policy not satisfied/), { timeout: 5_000 });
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

const valueOf = <T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

describe("running a witness", () => {
  it("signs subtrees of a checkpoint it cosigned when its key is ML-DSA-44", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await cosignerKey(cwd, "witness.example/subtrees", "witness", ["--mldsa"]);
      const witness = await startWitness(cwd);
      try {
        const leafHashes = Array.from({ length: 14 }, (_, i) => leafHash(new TextEncoder().encode(`leaf ${i}`)));
        const text = formatCheckpoint({ origin: "example.com/log", size: 14n, rootHash: rootHash(leafHashes), extensions: [] });
        const checkpoint = valueOf(await signNote({ text, signers: [signerFromKey(await readFile(join(cwd, "log.key"), "utf8"))] }));
        const lines = valueOf(
          await createWitnessClient({ url: witness.url, verifier: valueOf(parseCosignerVerifierKey(key)) }).addCheckpoint({
            checkpoint,
            size: 14n,
            proof: async () => [],
          }),
        );
        const signed = await createSubtreeSigningClient({ url: witness.url, verifier: valueOf(parseSubtreeVerifierKey(key)) }).signSubtree({
          start: 8n,
          end: 13n,
          hash: rootHash(leafHashes.slice(8, 13)),
          proof: subtreeConsistencyProof({ leafHashes, start: 8n, end: 13n }),
          checkpoint: `${text}\n${lines}`,
        });
        expect(signed.ok).toBe(true);
      } finally {
        await witness.stop();
      }
    }));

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

  it("reports a witness's background errors, such as storage it can't write, through the command's error output", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await witnessKey(cwd);
      const witness = await startWitness(cwd);
      await writeFile(join(cwd, "witness-state", "checkpoints"), "a file where the witness keeps a folder\n");
      try {
        await writePolicy(cwd, key, witness.url);
        await writeFile(join(cwd, "a.txt"), "first\n");
        await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "--witness-policy", "witnesses.policy", "a.txt"], { cwd });
        expect(witness.err[0]).toMatch(/^error: .*ENOTDIR/);
      } finally {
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

const mirrorKey = (cwd: string): Promise<string> => cosignerKey(cwd, "mirror.example", "mirror");

const startMirror = (cwd: string): Promise<Running> =>
  started(["mirror", "--storage-dir", "mirror-state", "--cosigner-key", "mirror.key", "--log", "log.pub", "--port", "0"], { cwd });

const ORIGIN_HASH = createHash("sha256").update("example.com/log").digest("hex");

describe("running a mirror", () => {
  it("keeps a copy of a log served with --mirror, which clients can check entries against", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const key = await mirrorKey(cwd);
      const mirror = await startMirror(cwd);
      const log = await started(
        ["serve", "--storage-dir", "my-log", "--private-key", "log.key", "--mirror", `${key} ${mirror.url}`, ...FAST],
        { cwd },
      );
      try {
        expect(mirror.out[0]).toBe(`mirror.example is mirroring example.com/log at ${mirror.url}`);
        expect((await add(log.url, "a")).status).toBe(200);
        expect((await add(log.url, "b")).status).toBe(200);
        const copy = createLogClient({ fetcher: createHttpFetcher({ baseUrl: `${mirror.url}${ORIGIN_HASH}/` }), logVerifier: await logVerifier(cwd) });
        await vi.waitFor(async () => expect((await copy.verifyEntry({ entry: new TextEncoder().encode("b"), index: 1n })).ok).toBe(true), {
          timeout: 5_000,
        });
        const served = await fetch(new URL(`${ORIGIN_HASH}/checkpoint`, mirror.url));
        const mirrorVerifier = parseCosignerVerifierKey(key);
        const opened = mirrorVerifier.ok
          ? await openNote({ message: new Uint8Array(await served.arrayBuffer()), verifiers: [await logVerifier(cwd), mirrorVerifier.value] })
          : undefined;
        expect(opened?.ok && opened.value.verifiedSignatures.map(({ name }) => name)).toEqual(["example.com/log", "mirror.example"]);
      } finally {
        await log.stop();
        await mirror.stop();
      }
    }));

  it.each(["http://127.0.0.1:2026/", "KEY http://127.0.0.1:2026/ extra"])("refuses a --mirror that isn't a mirror's key followed by its URL: %s", (option) =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(["serve", "--storage-dir", "my-log", "--private-key", "log.key", "--mirror", option], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err).toEqual([`cannot run: --mirror needs a mirror's key and its URL, separated by a space: ${JSON.stringify(option)}`]);
    }));

  it("refuses a --mirror whose key isn't a witness key", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const logKey = (await readFile(join(cwd, "log.pub"), "utf8")).trim();
      const ran = await tessellog(["serve", "--storage-dir", "my-log", "--private-key", "log.key", "--mirror", `${logKey} http://127.0.0.1:2026/`], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^cannot run: invalid mirror key in --mirror: /);
    }));
});

const busyPort = async (): Promise<{ readonly port: string; readonly close: () => Promise<void> }> => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return { port: typeof address === "object" && address !== null ? String(address.port) : "", close: () => new Promise((resolve) => server.close(() => resolve())) };
};

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

describe("failing to start", () => {
  it.each([
    { command: "serve", args: ["serve", "--storage-dir", "state", "--private-key", "log.key"] },
    { command: "witness", args: ["witness", "--storage-dir", "state", "--cosigner-key", "witness.key", "--log", "log.pub"] },
    { command: "mirror", args: ["mirror", "--storage-dir", "state", "--cosigner-key", "witness.key", "--log", "log.pub"] },
  ])("releases its storage when $command can't listen", ({ args }) =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await witnessKey(cwd);
      const busy = await busyPort();
      try {
        const ran = await tessellog([...args, "--port", busy.port], { cwd });
        expect([ran.code, ran.err[0]?.startsWith("cannot run: listen EADDRINUSE")]).toEqual([3, true]);
        expect(await exists(join(cwd, "state", ".state", "lock"))).toBe(false);
      } finally {
        await busy.close();
      }
    }));
});

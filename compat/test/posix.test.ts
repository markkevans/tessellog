import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAppender } from "@tessellog/appender";
import { createLogClient, createMemoryCheckpointStore } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { consistencyProofFromTiles, generateCosignerKey, parseCosignerKey, parseCosignerVerifierKey, signerFromKey, verifierFromKey, type TileAddress } from "@tessellog/core";
import { openPosixAntispamStore, openPosixDriver, openPosixWitnessStore } from "@tessellog/driver-posix";
import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";
import { createWitness, createWitnessClient } from "@tessellog/witness";
import { describe, expect, it, vi } from "vitest";
import { entry, INTEGRATED, ORIGIN, SEQUENCED, SIGNER_KEY, VERIFIER_KEY, writePosixStores } from "../writers/posix.js";

const FIXTURES = fileURLToPath(new URL("../format-1/posix", import.meta.url));

const withCopy = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-compat-"));
  try {
    await cp(FIXTURES, root, { recursive: true });
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
};

const filesIn = async (root: string): Promise<ReadonlyMap<string, string>> => {
  const names = (await readdir(root, { recursive: true, withFileTypes: true })).filter((found) => found.isFile());
  const files = await Promise.all(
    names.map(async (found) => {
      const path = join(found.parentPath, found.name);
      return [path.slice(root.length + 1), (await readFile(path)).toString("hex")] as const;
    }),
  );
  return new Map([...files].sort(([a], [b]) => a.localeCompare(b)));
};

const sha256 = (data: Uint8Array): Uint8Array => new Uint8Array(createHash("sha256").update(data).digest());

const continueLog = async (root: string, added: number): Promise<void> => {
  const driver = await openPosixDriver({ root });
  const appender = createAppender({ driver, signer: signerFromKey(SIGNER_KEY), batching: { writeAtSize: 1 }, checkpointInterval: 10 });
  try {
    await appender.awaitPublication(BigInt(SEQUENCED - 1));
    await Promise.all(Array.from({ length: added }, (_, i) => appender.add(entry(SEQUENCED + i))));
    await appender.awaitPublication(BigInt(SEQUENCED + added - 1));
  } finally {
    await appender.shutdown();
    await driver.close();
  }
};

const streamedEntries = async (root: string): Promise<readonly string[]> => {
  const trusted = await readFile(join(FIXTURES, "log", "checkpoint"), "utf8");
  const client = createLogClient({
    fetcher: createFileFetcher({ root }),
    logVerifier: verifierFromKey(VERIFIER_KEY),
    trustStore: createMemoryCheckpointStore(trusted),
  });
  const latest = await client.latestCheckpoint();
  if (!latest.ok) throw new Error(latest.error);
  const checked = await client.checkLog();
  if (!checked.ok) throw new Error(checked.error);
  const streamed: string[] = [];
  for await (const item of client.entries({ checkpoint: latest.value.checkpoint })) {
    if (!item.ok) throw new Error(item.error);
    streamed.push(new TextDecoder().decode(item.value.entry));
  }
  return streamed;
};

const expectedEntries = (size: number): readonly string[] => Array.from({ length: size }, (_, i) => new TextDecoder().decode(entry(i)));

describe("format 1 of the POSIX stores", () => {
  it("is what this release writes, byte for byte", async () => {
    const root = await mkdtemp(join(tmpdir(), "tessellog-compat-"));
    try {
      await writePosixStores(root);
      expect(await filesIn(root)).toEqual(await filesIn(FIXTURES));
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("opens a format 1 log, integrates what it had sequenced, and grows it consistently with its last checkpoint", () =>
    withCopy(async (root) => {
      await continueLog(join(root, "log"), 5);
      expect(await streamedEntries(join(root, "log"))).toEqual(expectedEntries(SEQUENCED + 5));
    }), 30_000);

  it("opens a log written before format markers as format 1, and marks it", () =>
    withCopy(async (root) => {
      await rm(join(root, "log", ".state", "format"));
      await continueLog(join(root, "log"), 0);
      expect(await readFile(join(root, "log", ".state", "format"), "utf8")).toBe("tessellog log format 1\n");
      expect(await streamedEntries(join(root, "log"))).toEqual(expectedEntries(SEQUENCED));
    }), 30_000);

  it("recognises entries its format 1 antispam store recorded, and follows on from them", () =>
    withCopy(async (root) => {
      const driver = await openPosixDriver({ root: join(root, "log") });
      const store = await openPosixAntispamStore({ root: join(root, "antispam") });
      const appender = createAppender({ driver, signer: signerFromKey(SIGNER_KEY), batching: { writeAtSize: 1 }, checkpointInterval: 10, antispam: { store } });
      try {
        expect(await appender.add(entry(5))).toEqual({ index: 5n, isDup: true });
        await vi.waitFor(async () => expect(await store.lookup(sha256(entry(SEQUENCED - 1)))).toBe(BigInt(SEQUENCED - 1)), { timeout: 10_000 });
      } finally {
        await appender.shutdown();
        await driver.close();
      }
    }), 30_000);

  it("cosigns growth from the checkpoint its format 1 witness store recorded", () =>
    withCopy(async (root) => {
      await continueLog(join(root, "log"), 0);
      const witnessKeys = generateCosignerKey({ name: "witness.example.com", algorithm: "ed25519" });
      if (!witnessKeys.ok) throw new Error(witnessKeys.error);
      const cosigner = parseCosignerKey(witnessKeys.value.signerKey);
      const witnessVerifier = parseCosignerVerifierKey(witnessKeys.value.verifierKey);
      if (!cosigner.ok || !witnessVerifier.ok) throw new Error("could not parse the witness's keys");
      const store = await openPosixWitnessStore({ root: join(root, "witness") });
      const logVerifier = verifierFromKey(VERIFIER_KEY);
      const witness = createWitness({ cosigners: [cosigner.value], logs: [{ origin: ORIGIN, verifiers: [logVerifier] }], store });
      try {
        expect(await store.latest(ORIGIN)).toMatchObject({ size: BigInt(INTEGRATED) });
        const tiles = createFileFetcher({ root: join(root, "log") });
        const readTile = async (address: TileAddress): Promise<Uint8Array> => {
          const tile = await tiles.readTile(address);
          if (tile === undefined) throw new Error("missing tile");
          return tile;
        };
        const client = createWitnessClient({ url: "http://witness/", verifier: witnessVerifier.value, fetch: async (input, init) => witness.handle(new Request(input, init)) });
        const cosigned = await client.addCheckpoint({
          checkpoint: await readFile(join(root, "log", "checkpoint"), "utf8"),
          size: BigInt(SEQUENCED),
          proof: (oldSize) => consistencyProofFromTiles({ oldSize, newSize: BigInt(SEQUENCED), readTile }),
        });
        expect(cosigned).toMatchObject({ ok: true });
        expect(await store.latest(ORIGIN)).toMatchObject({ size: BigInt(SEQUENCED) });
      } finally {
        await store.close();
      }
    }), 30_000);

  it("reads back the checkpoints, tiles and bundles its format 1 mirror store holds", () =>
    withCopy(async (root) => {
      const store = await openPosixMirrorStore({ root: join(root, "mirror") });
      try {
        const log = (path: string): Promise<Buffer> => readFile(join(root, "log", path));
        expect({
          checkpoint: await store.readCheckpoint(ORIGIN),
          pending: await store.readPending(ORIGIN),
          tile: await store.readTile(ORIGIN, { level: 0, index: 0n, width: INTEGRATED }),
          bundle: await store.readEntryBundle(ORIGIN, { index: 0n, width: INTEGRATED }),
        }).toEqual({
          checkpoint: new Uint8Array(await log("checkpoint")),
          pending: new Uint8Array(await log("checkpoint")),
          tile: new Uint8Array(await log("tile/0/000.p/200")),
          bundle: new Uint8Array(await log("tile/entries/000.p/200")),
        });
      } finally {
        await store.close();
      }
    }));
});

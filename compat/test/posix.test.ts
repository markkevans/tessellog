import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFileFetcher } from "@tessellog/client/node";
import { consistencyProofFromTiles, generateCosignerKey, parseCosignerKey, parseCosignerVerifierKey, verifierFromKey, type TileAddress } from "@tessellog/core";
import { openPosixAntispamStore, openPosixDriver, openPosixWitnessStore } from "@tessellog/driver-posix";
import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";
import { createWitness, createWitnessClient } from "@tessellog/witness";
import { describe, expect, it } from "vitest";
import { INTEGRATED, ORIGIN, SEQUENCED, VERIFIER_KEY, writePosixStores } from "../writers/posix.js";
import { continueLog, expectedEntries, recognisesAndFollows, streamedEntries } from "./continuing.js";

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

const continuePosixLog = async (root: string, added: number): Promise<void> => {
  const driver = await openPosixDriver({ root });
  try {
    await continueLog(driver, added);
  } finally {
    await driver.close();
  }
};

const streamedPosixEntries = (root: string): Promise<readonly string[]> => streamedEntries(createFileFetcher({ root }));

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
      await continuePosixLog(join(root, "log"), 5);
      expect(await streamedPosixEntries(join(root, "log"))).toEqual(expectedEntries(SEQUENCED + 5));
    }), 30_000);

  it("opens a log written before format markers as format 1, and marks it", () =>
    withCopy(async (root) => {
      await rm(join(root, "log", ".state", "format"));
      await continuePosixLog(join(root, "log"), 0);
      expect(await readFile(join(root, "log", ".state", "format"), "utf8")).toBe("tessellog log format 1\n");
      expect(await streamedPosixEntries(join(root, "log"))).toEqual(expectedEntries(SEQUENCED));
    }), 30_000);

  it("recognises entries its format 1 antispam store recorded, and follows on from them", () =>
    withCopy(async (root) => {
      const driver = await openPosixDriver({ root: join(root, "log") });
      try {
        await recognisesAndFollows(driver, await openPosixAntispamStore({ root: join(root, "antispam") }));
      } finally {
        await driver.close();
      }
    }), 30_000);

  it("cosigns growth from the checkpoint its format 1 witness store recorded", () =>
    withCopy(async (root) => {
      await continuePosixLog(join(root, "log"), 0);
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

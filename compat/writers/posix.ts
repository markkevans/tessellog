import { createHash } from "node:crypto";
import { join } from "node:path";
import { encodeBundle, formatCheckpoint, integrate, leafHash, signerFromKey, signNote, type Tile } from "@tessellog/core";
import { openPosixAntispamStore, openPosixDriver, openPosixWitnessStore } from "@tessellog/driver-posix";
import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";

export const ORIGIN = "PeterNeumann";
export const SIGNER_KEY = "PRIVATE+KEY+PeterNeumann+c74f20a3+AYEKFALVFGyNhPJEMzD1QIDr+Y7hfZx09iUvxdXHKDFz";
export const VERIFIER_KEY = "PeterNeumann+c74f20a3+ARpc2QcUPDhMQegwxbzhKqiBfsVkmqq/LDE4izWy10TW";
export const INTEGRATED = 200;
export const SEQUENCED = 300;

export const entry = (index: number): Uint8Array => new TextEncoder().encode(`format 1 entry ${index}`);

const entries = (from: number, to: number): readonly Uint8Array[] => Array.from({ length: to - from }, (_, i) => entry(from + i));

type WrittenLog = {
  readonly rootHash: Uint8Array;
  readonly checkpoint: Uint8Array;
  readonly tiles: readonly Tile[];
  readonly bundle: Uint8Array;
};

const writeLog = async (root: string): Promise<WrittenLog> => {
  const driver = await openPosixDriver({ root });
  try {
    await driver.sequence(entries(0, INTEGRATED));
    await driver.sequence(entries(INTEGRATED, SEQUENCED));
    const integrated = entries(0, INTEGRATED);
    const { rootHash, tiles } = await integrate({
      fromSize: 0n,
      leafHashes: integrated.map(leafHash),
      readTile: async (address) => {
        throw new Error(`a new tree has no tile ${address.level}/${address.index}`);
      },
    });
    const bundle = encodeBundle(integrated);
    await driver.writeIntegration({ fromSize: 0n, size: BigInt(INTEGRATED), rootHash, tiles, bundles: [{ index: 0n, width: INTEGRATED, data: bundle }] });
    const signed = await signNote({ text: formatCheckpoint({ origin: ORIGIN, size: BigInt(INTEGRATED), rootHash, extensions: [] }), signers: [signerFromKey(SIGNER_KEY)] });
    if (!signed.ok) throw new Error(signed.error);
    const checkpoint = new TextEncoder().encode(signed.value);
    await driver.writeCheckpoint(checkpoint, undefined);
    return { rootHash, checkpoint, tiles, bundle };
  } finally {
    await driver.close();
  }
};

const writeAntispam = async (root: string): Promise<void> => {
  const store = await openPosixAntispamStore({ root });
  await store.record(
    entries(0, INTEGRATED).map((data, index) => ({ identity: new Uint8Array(createHash("sha256").update(data).digest()), index: BigInt(index) })),
    BigInt(INTEGRATED),
  );
};

const writeWitness = async (root: string, { rootHash }: WrittenLog): Promise<void> => {
  const store = await openPosixWitnessStore({ root });
  try {
    await store.advance(ORIGIN, 0n, { size: BigInt(INTEGRATED), rootHash });
  } finally {
    await store.close();
  }
};

const writeMirror = async (root: string, { checkpoint, tiles, bundle }: WrittenLog): Promise<void> => {
  const store = await openPosixMirrorStore({ root });
  try {
    await store.replacePending(ORIGIN, checkpoint, undefined);
    await store.replaceCheckpoint(ORIGIN, checkpoint, undefined);
    await Promise.all(tiles.map((tile) => store.writeTile(ORIGIN, tile, tile.hashes)));
    await store.writeEntryBundle(ORIGIN, { index: 0n, width: INTEGRATED }, bundle);
  } finally {
    await store.close();
  }
};

export const writePosixStores = async (directory: string): Promise<void> => {
  const log = await writeLog(join(directory, "log"));
  await writeAntispam(join(directory, "antispam"));
  await writeWitness(join(directory, "witness"), log);
  await writeMirror(join(directory, "mirror"), log);
};

import { createHash } from "node:crypto";
import type { AntispamStore, LogDriver } from "@tessellog/appender/driver";
import { encodeBundle, formatCheckpoint, integrate, leafHash, signerFromKey, signNote, type Tile } from "@tessellog/core";

export const ORIGIN = "PeterNeumann";
export const SIGNER_KEY = "PRIVATE+KEY+PeterNeumann+c74f20a3+AYEKFALVFGyNhPJEMzD1QIDr+Y7hfZx09iUvxdXHKDFz";
export const VERIFIER_KEY = "PeterNeumann+c74f20a3+ARpc2QcUPDhMQegwxbzhKqiBfsVkmqq/LDE4izWy10TW";
export const INTEGRATED = 200;
export const SEQUENCED = 300;

export const entry = (index: number): Uint8Array => new TextEncoder().encode(`format 1 entry ${index}`);

const entries = (from: number, to: number): readonly Uint8Array[] => Array.from({ length: to - from }, (_, i) => entry(from + i));

export type WrittenLog = {
  readonly rootHash: Uint8Array;
  readonly checkpoint: Uint8Array;
  readonly tiles: readonly Tile[];
  readonly bundle: Uint8Array;
};

export const writeLog = async (driver: LogDriver): Promise<WrittenLog> => {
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
};

export const writeAntispam = async (store: AntispamStore): Promise<void> => {
  await store.record(
    entries(0, INTEGRATED).map((data, index) => ({ identity: new Uint8Array(createHash("sha256").update(data).digest()), index: BigInt(index) })),
    BigInt(INTEGRATED),
  );
};


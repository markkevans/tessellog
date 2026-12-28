import type { LogDriver } from "@tessellog/appender";
import {
  consistencyProofFromTiles,
  inclusionProofFromTiles,
  leafHash,
  openCheckpoint,
  tilePath,
  verifyConsistency,
  verifyInclusion,
  type Checkpoint,
  type NoteVerifier,
  type TileAddress,
} from "@tessellog/core";

export type Fault = {
  readonly method: keyof LogDriver;
  readonly call: number;
  readonly kind: "fail" | "crash" | "land-then-fail" | "land-then-crash";
};

export const faultyDriver = (inner: LogDriver, faults: readonly Fault[]): LogDriver => {
  let calls: Readonly<Partial<Record<keyof LogDriver, number>>> = {};
  let crashed = false;
  const guard = async <T>(method: keyof LogDriver, run: () => Promise<T>): Promise<T> => {
    if (crashed) {
      throw new Error("driver crashed");
    }
    const call = (calls[method] ?? 0) + 1;
    calls = { ...calls, [method]: call };
    const fault = faults.find((candidate) => candidate.method === method && candidate.call === call);
    if (fault?.kind === "crash") {
      crashed = true;
      throw new Error(`injected crash: ${method} call ${call}`);
    }
    if (fault?.kind === "fail") {
      throw new Error(`injected failure: ${method} call ${call}`);
    }
    const result = await run();
    if (fault?.kind === "land-then-crash") {
      crashed = true;
      throw new Error(`injected crash after landing: ${method} call ${call}`);
    }
    if (fault?.kind === "land-then-fail") {
      throw new Error(`injected failure after landing: ${method} call ${call}`);
    }
    return result;
  };
  return {
    sequence: (entries) => guard("sequence", () => inner.sequence(entries)),
    readSequenced: (fromIndex) => guard("readSequenced", () => inner.readSequenced(fromIndex)),
    readTreeState: () => guard("readTreeState", () => inner.readTreeState()),
    readTile: (address) => guard("readTile", () => inner.readTile(address)),
    readEntryBundle: (address) => guard("readEntryBundle", () => inner.readEntryBundle(address)),
    writeIntegration: (update) => guard("writeIntegration", () => inner.writeIntegration(update)),
    readCheckpoint: () => guard("readCheckpoint", () => inner.readCheckpoint()),
    writeCheckpoint: (checkpoint, replaces) => guard("writeCheckpoint", () => inner.writeCheckpoint(checkpoint, replaces)),
    collectGarbage: (upToSize) => guard("collectGarbage", () => inner.collectGarbage(upToSize)),
  };
};

export type Acknowledged = {
  readonly entry: Uint8Array;
  readonly index: bigint;
};

type TileReader = (address: TileAddress) => Promise<Uint8Array>;

const tileReader = (driver: LogDriver): TileReader => {
  const reads = new Map<string, Promise<Uint8Array>>();
  const readOnce = async (address: TileAddress): Promise<Uint8Array> => {
    const tile = await driver.readTile(address);
    if (tile === undefined) {
      throw new Error(`missing tile ${tilePath(address)}`);
    }
    return tile;
  };
  return (address) => {
    const path = tilePath(address);
    const pending = reads.get(path) ?? readOnce(address);
    reads.set(path, pending);
    return pending;
  };
};

const pairProblem = async (readTile: TileReader, older: Checkpoint, newer: Checkpoint): Promise<readonly string[]> => {
  if (newer.size < older.size) {
    return [`published size went down from ${older.size} to ${newer.size}`];
  }
  if (older.size === 0n) {
    return [];
  }
  const consistent = verifyConsistency({
    oldSize: older.size,
    newSize: newer.size,
    oldRoot: older.rootHash,
    newRoot: newer.rootHash,
    proof: await consistencyProofFromTiles({ oldSize: older.size, newSize: newer.size, readTile }),
  });
  return consistent.ok ? [] : [`checkpoints at sizes ${older.size} and ${newer.size} are not consistent: ${consistent.error}`];
};

const entryProblem = async (readTile: TileReader, latest: Checkpoint, { entry, index }: Acknowledged): Promise<readonly string[]> => {
  if (index >= latest.size) {
    return [`entry acknowledged at index ${index} is outside the latest checkpoint of size ${latest.size}`];
  }
  const included = verifyInclusion({
    leafIndex: index,
    treeSize: latest.size,
    leafHash: leafHash(entry),
    proof: await inclusionProofFromTiles({ leafIndex: index, treeSize: latest.size, readTile }),
    rootHash: latest.rootHash,
  });
  return included.ok ? [] : [`entry acknowledged at index ${index} does not verify in the latest checkpoint: ${included.error}`];
};

export const checkLogInvariants = async ({
  driver,
  origin,
  logVerifier,
  acknowledged,
  checkpoints,
}: {
  readonly driver: LogDriver;
  readonly origin: string;
  readonly logVerifier: NoteVerifier;
  readonly acknowledged: readonly Acknowledged[];
  readonly checkpoints: readonly Uint8Array[];
}): Promise<readonly string[]> => {
  const opened = await Promise.all(checkpoints.map((message) => openCheckpoint({ message, origin, logVerifier })));
  const unopened = opened.flatMap((result, i) => (result.ok ? [] : [`published checkpoint ${i} does not open: ${result.error}`]));
  const trees = opened.flatMap((result) => (result.ok ? [result.value.checkpoint] : []));
  const readTile = tileReader(driver);
  const pairs = await Promise.all(trees.slice(1).map((newer, i) => pairProblem(readTile, trees[i] ?? newer, newer)));
  const latest = trees.at(-1);
  const entries = latest === undefined ? [] : await Promise.all(acknowledged.map((ack) => entryProblem(readTile, latest, ack)));
  return [...unopened, ...pairs.flat(), ...entries.flat()];
};

import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender, type LogDriver } from "@tessellog/appender";
import { formatCheckpoint, leafHash, openCheckpoint, rootHash, toHex } from "@tessellog/core";
import { faultyDriver } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./fixtures/keys.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const randomFrom = (seed: number) => {
  let state = seed >>> 0;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    const next = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((next ^ (next >>> 14)) >>> 0) % below;
  };
};

type Damage = "flip-tile" | "flip-bundle" | "delete-checkpoint" | "unsigned-empty-checkpoint" | "rewrite-tree" | "delete-last-batch" | "empty-last-batch";

const DAMAGE: readonly Damage[] = ["flip-tile", "flip-bundle", "delete-checkpoint", "unsigned-empty-checkpoint", "rewrite-tree", "delete-last-batch", "empty-last-batch"];

const RANDOM_SEED = Number(process.env["TESSELLOG_MODEL_SEED"] ?? Math.floor(Math.random() * 1_000_000_000));

const filesUnder = async (root: string, directory: string): Promise<readonly string[]> =>
  (await readdir(join(root, directory), { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && !entry.name.includes(".tmp-"))
    .map((entry) => join(entry.parentPath, entry.name));

const flipByte = async (path: string, random: (below: number) => number): Promise<void> => {
  const bytes = new Uint8Array(await readFile(path));
  if (bytes.length > 0) {
    const at = random(bytes.length);
    await writeFile(path, Uint8Array.from(bytes, (byte, i) => (i === at ? byte ^ 0xff : byte)));
  }
};

const lastBatch = async (root: string): Promise<string | undefined> => [...(await filesUnder(root, ".state/sequenced"))].sort().at(-1);

const damage = async (root: string, kind: Damage, random: (below: number) => number): Promise<void> => {
  if (kind === "rewrite-tree") {
    const size = BigInt(1 + random(2_000));
    const forged = Uint8Array.from({ length: 32 }, () => random(256));
    await writeFile(join(root, ".state/tree"), formatCheckpoint({ origin: "tessellog tree state", size, rootHash: forged, extensions: [] }));
    return;
  }
  if (kind === "unsigned-empty-checkpoint") {
    await writeFile(join(root, "checkpoint"), `${formatCheckpoint({ origin: LOG_KEY_NAME, size: 0n, rootHash: rootHash([]), extensions: [] })}\n`);
    return;
  }
  if (kind === "delete-last-batch" || kind === "empty-last-batch") {
    const batch = await lastBatch(root);
    await (batch === undefined ? Promise.resolve() : kind === "delete-last-batch" ? rm(batch) : writeFile(batch, new Uint8Array()));
    return;
  }
  const tiles = (await filesUnder(root, "tile")).filter((path) => !path.includes("/tile/entries/"));
  const bundles = await filesUnder(root, "tile/entries");
  const pick = (paths: readonly string[]): string | undefined => paths[random(Math.max(paths.length, 1))];
  const target = kind === "flip-tile" ? pick(tiles) : kind === "flip-bundle" ? pick(bundles) : join(root, "checkpoint");
  if (target === undefined) {
    return;
  }
  await (kind === "delete-checkpoint" ? rm(target, { force: true }) : flipByte(target, random));
};

type Run = {
  readonly acknowledged: Map<bigint, string>;
  readonly conflicts: string[];
  readonly published: Uint8Array[];
};

const session = async (root: string, run: Run, random: (below: number) => number, wrap: (driver: LogDriver) => LogDriver): Promise<void> => {
  const driver = await openPosixDriver({ root }).catch(() => undefined);
  if (driver === undefined) {
    return;
  }
  const appender = createAppender({
    driver: wrap(driver),
    signer: logSigner(),
    batching: { maxSize: 1 + random(4), maxAge: 1 },
    checkpointInterval: 15,
    garbageCollection: { interval: 0 },
    onError: () => undefined,
  });
  const texts = Array.from({ length: 1 + random(40) }, (_, i) => `entry ${run.acknowledged.size + run.conflicts.length}-${i}-${random(1_000_000)}`);
  const added = await Promise.all(
    texts.map((text) => appender.add(new TextEncoder().encode(text)).then(({ index }) => ({ text, index }), () => undefined)),
  );
  added.forEach((result) => {
    if (result === undefined) {
      return;
    }
    const earlier = run.acknowledged.get(result.index);
    if (earlier !== undefined && earlier !== result.text) {
      run.conflicts.push(`index ${result.index} was acknowledged for "${earlier}" and for "${result.text}"`);
    }
    run.acknowledged.set(result.index, earlier ?? result.text);
  });
  const last = added.filter((result) => result !== undefined).at(-1);
  await (last === undefined ? Promise.resolve() : appender.awaitPublication(last.index, { signal: AbortSignal.timeout(300) }).catch(() => undefined));
  await appender.shutdown().catch(() => undefined);
  const checkpoint = await driver.readCheckpoint().catch(() => undefined);
  if (checkpoint !== undefined) {
    run.published.push(checkpoint);
  }
  await driver.close();
};

const honestRoot = (acknowledged: Map<bigint, string>, size: bigint): Uint8Array | undefined => {
  const leaves = Array.from({ length: Number(size) }, (_, i) => acknowledged.get(BigInt(i)));
  return leaves.every((text) => text !== undefined)
    ? rootHash(leaves.map((text) => leafHash(new TextEncoder().encode(text ?? ""))))
    : undefined;
};

const violationsAfterDamage = async (seed: number): Promise<readonly string[]> => {
  const random = randomFrom(seed);
  const root = await makeTempDir();
  try {
    const run: Run = { acknowledged: new Map(), conflicts: [], published: [] };
    const firstPublicationOnly = random(2) === 0;
    await session(root, run, random, (driver) =>
      firstPublicationOnly ? faultyDriver(driver, [{ method: "writeCheckpoint", call: 2, kind: "crash" }]) : driver,
    );
    const kind = DAMAGE[random(DAMAGE.length)] ?? "flip-tile";
    await damage(root, kind, random);
    const before = run.published.length;
    await session(root, run, random, (driver) => driver);
    await session(root, run, random, (driver) => driver);
    const signedAfter = await Promise.all(
      run.published.slice(before).map(async (message) => openCheckpoint({ message, origin: LOG_KEY_NAME, logVerifier: logVerifier() })),
    );
    const wrongRoots = signedAfter.flatMap((opened) => {
      if (!opened.ok) {
        return [];
      }
      const { size, rootHash: signed } = opened.value.checkpoint;
      const expected = honestRoot(run.acknowledged, size);
      return expected !== undefined && toHex(expected) === toHex(signed) ? [] : [`after ${kind}, signed a checkpoint of size ${size} that isn't the acknowledged entries`];
    });
    return [...run.conflicts, ...wrongRoots];
  } finally {
    await removeDir(root);
  }
};

describe("a POSIX log after damage at rest", () => {
  it.concurrent.each([...Array.from({ length: 12 }, (_, i) => 3000 + i), RANDOM_SEED])(
    "never signs anything but the entries it acknowledged (seed %i)",
    async (seed) => {
      expect(await violationsAfterDamage(seed)).toEqual([]);
    },
    60_000,
  );
});

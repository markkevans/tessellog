import { createAppender, createMemoryDriver, type Appender, type LogDriver } from "@tessellog/appender";
import { tilePath } from "@tessellog/core";
import { checkLogInvariants, faultyDriver, type Acknowledged, type Fault } from "@tessellog/driver-conformance";
import { describe, expect, it, vi } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./fixtures/keys.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const failingTreeWrites = new Set<string>();

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rename: async (from: string, to: string) => {
      if (to.endsWith("/.state/tree") && failingTreeWrites.has(to.slice(0, -"/.state/tree".length))) {
        throw Object.assign(new Error("input/output error"), { code: "EIO" });
      }
      return actual.rename(from, to);
    },
  };
});

const randomFrom = (seed: number) => {
  let state = seed >>> 0;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    const next = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((next ^ (next >>> 14)) >>> 0) % below;
  };
};

const FAULT_KINDS: readonly Fault["kind"][] = ["crash", "land-then-crash", "land-then-fail"];

const RANDOM_SEED = Number(process.env["TESSELLOG_MODEL_SEED"] ?? Math.floor(Math.random() * 1_000_000_000));

const METHODS: readonly Fault["method"][] = ["sequence", "readSequenced", "readTreeState", "readTile", "writeIntegration", "readCheckpoint", "writeCheckpoint"];

type Storage = {
  readonly open: () => Promise<LogDriver>;
  readonly withFailingTreeWrites: (run: () => Promise<void>) => Promise<void>;
  readonly close: (driver: LogDriver) => Promise<void>;
  readonly cleanup: () => Promise<void>;
};

const memoryStorage = async (): Promise<Storage> => {
  const driver = createMemoryDriver();
  return { open: async () => driver, withFailingTreeWrites: (run) => run(), close: async () => undefined, cleanup: async () => undefined };
};

const posixStorage = async (): Promise<Storage> => {
  const root = await makeTempDir();
  const open = new Map<LogDriver, () => Promise<void>>();
  return {
    open: async () => {
      const driver = await openPosixDriver({ root });
      open.set(driver, driver.close);
      return driver;
    },
    withFailingTreeWrites: async (run) => {
      failingTreeWrites.add(root);
      try {
        await run();
      } finally {
        failingTreeWrites.delete(root);
      }
    },
    close: async (driver) => {
      await open.get(driver)?.();
      open.delete(driver);
    },
    cleanup: () => removeDir(root),
  };
};

const tamperingReads = (driver: LogDriver, target: string): LogDriver => ({
  ...driver,
  readTile: async (address) => {
    const tile = await driver.readTile(address);
    return tile !== undefined && tilePath(address) === target ? Uint8Array.from(tile, (byte, i) => (i === 0 ? byte ^ 0xff : byte)) : tile;
  },
});

const quietly = (appender: Appender, run: () => Promise<void>): Promise<void> => run().catch(() => undefined);

const runModel = async (storage: Storage, seed: number, actions: number): Promise<readonly string[]> => {
  const random = randomFrom(seed);
  const acknowledged: Acknowledged[] = [];
  const checkpoints: Uint8Array[] = [];
  let next = 0;
  const notePublished = async (driver: LogDriver): Promise<void> => {
    const latest = await driver.readCheckpoint();
    const last = checkpoints.at(-1);
    if (latest !== undefined && (last === undefined || Buffer.compare(latest, last) !== 0)) {
      checkpoints.push(latest);
    }
  };
  const session = async (wrap: (driver: LogDriver) => LogDriver, steps: number): Promise<void> => {
    const inner = await storage.open();
    const appender = createAppender({
      driver: wrap(inner),
      signer: logSigner(),
      batching: { maxSize: 1 + random(4), maxAge: 1 },
      checkpointInterval: 20,
      garbageCollection: { interval: 0 },
      onError: () => undefined,
    });
    for (const _ of Array.from({ length: steps })) {
      const texts = Array.from({ length: 1 + random(30) }, () => `entry ${next++}`);
      await quietly(appender, async () => {
        const added = await Promise.all(texts.map(async (text) => ({ entry: new TextEncoder().encode(text), index: (await appender.add(new TextEncoder().encode(text))).index })));
        acknowledged.push(...added);
        if (random(2) === 0) {
          await appender.awaitPublication(added.at(-1)?.index ?? 0n, { signal: AbortSignal.timeout(150) });
        }
      });
      await notePublished(inner);
    }
    await quietly(appender, () => appender.shutdown());
    await notePublished(inner);
    await storage.close(inner);
  };
  for (const _ of Array.from({ length: actions })) {
    const choice = random(5);
    if (choice === 0) {
      const fault: Fault = { method: METHODS[random(METHODS.length)] ?? "sequence", call: 1 + random(6), kind: FAULT_KINDS[random(FAULT_KINDS.length)] ?? "crash" };
      await session((driver) => faultyDriver(driver, [fault]), 1 + random(3));
    } else if (choice === 1) {
      const inner = await storage.open();
      const size = (await inner.readTreeState()).size;
      await storage.close(inner);
      const target = size === 0n ? "tile/0/000.p/1" : tilePath({ level: 0, index: (size - 1n) / 256n, width: Number(((size - 1n) % 256n) + 1n) });
      await session((driver) => tamperingReads(driver, target), 1 + random(2));
    } else if (choice === 2) {
      await storage.withFailingTreeWrites(() => session((driver) => driver, 1 + random(2)));
    } else {
      await session((driver) => driver, 1 + random(3));
    }
  }
  const inner = await storage.open();
  const appender = createAppender({ driver: inner, signer: logSigner(), checkpointInterval: 20, onError: () => undefined });
  const highest = acknowledged.reduce((max, { index }) => (index > max ? index : max), -1n);
  if (highest >= 0n) {
    await appender.awaitPublication(highest, { signal: AbortSignal.timeout(5_000) });
  }
  await appender.shutdown();
  await notePublished(inner);
  const violations = await checkLogInvariants({ driver: inner, origin: LOG_KEY_NAME, logVerifier: logVerifier(), acknowledged, checkpoints });
  await storage.close(inner);
  return violations;
};

describe("a log under random crashes, restarts and tampering", () => {
  it.concurrent.each([...Array.from({ length: 10 }, (_, i) => 1000 + i), RANDOM_SEED])("keeps its invariants on the memory driver (seed %i)", async (seed) => {
    const storage = await memoryStorage();
    expect(await runModel(storage, seed, 8)).toEqual([]);
  }, 60_000);

  it.concurrent.each([...Array.from({ length: 4 }, (_, i) => 2000 + i), RANDOM_SEED])(
    "keeps its invariants on the POSIX driver (seed %i)",
    async (seed) => {
      const storage = await posixStorage();
      try {
        expect(await runModel(storage, seed, 6)).toEqual([]);
      } finally {
        await storage.cleanup();
      }
    },
    60_000,
  );
});

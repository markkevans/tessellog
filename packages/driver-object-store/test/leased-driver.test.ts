import type { Lease } from "@tessellog/appender";
import { rootHash } from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLeasedDriver, createMemoryCoordinator, createMemoryObjectStore } from "../src/index.js";

const DURATION = 60_000;
const RENEW_EVERY = 20_000;
const LOST = new Error("lost the single-writer lease");

type LeaseRow = { owner: string; expires: number };

const sharedLease = () => {
  const row: LeaseRow = { owner: "", expires: 0 };
  const acquire = async (owner: string): Promise<Lease> => {
    if (row.owner !== "" && row.expires >= Date.now()) {
      throw new Error("log is held by another writer");
    }
    row.owner = owner;
    row.expires = Date.now() + DURATION;
    return {
      renew: async () => {
        if (row.owner !== owner) {
          throw new Error("lost the single-writer lease");
        }
        row.expires = Date.now() + DURATION;
      },
      release: async () => {
        row.owner = row.owner === owner ? "" : row.owner;
      },
    };
  };
  return { acquire, row };
};

const leasedDriver = (lease: Lease) =>
  createLeasedDriver({
    objects: createMemoryObjectStore(),
    coordinator: createMemoryCoordinator(),
    lease,
    renewInterval: RENEW_EVERY,
  });

const EMPTY = { fromSize: 0n, size: 0n, rootHash: rootHash([]), tiles: [], bundles: [] };

afterEach(() => {
  vi.useRealTimers();
});

describe("holding the single-writer lease for the life of the writer", () => {
  it("renews the lease while the log is idle, so a second writer can't take it", async () => {
    vi.useFakeTimers();
    const { acquire } = sharedLease();
    const first = leasedDriver(await acquire("first"));
    await vi.advanceTimersByTimeAsync(10 * DURATION);
    await expect(acquire("second")).rejects.toEqual(new Error("log is held by another writer"));
    await first.close();
  });

  it("refuses every write once a renewal fails", async () => {
    vi.useFakeTimers();
    const { acquire, row } = sharedLease();
    const first = leasedDriver(await acquire("first"));
    row.owner = "second";
    await vi.advanceTimersByTimeAsync(RENEW_EVERY);
    const refusals = await Promise.allSettled([
      first.sequence([new TextEncoder().encode("a")]),
      first.writeIntegration(EMPTY),
      first.writeCheckpoint(new TextEncoder().encode("checkpoint\n"), undefined),
      first.collectGarbage(0n),
    ]);
    expect(refusals).toEqual(Array.from({ length: 4 }, () => ({ status: "rejected", reason: LOST })));
    expect(refusals.map((refusal) => refusal.status === "rejected" && refusal.reason instanceof Error && refusal.reason.cause)).toEqual(
      Array.from({ length: 4 }, () => LOST),
    );
    await first.close();
  });

  it("stops renewing and releases the lease when closed", async () => {
    vi.useFakeTimers();
    const { acquire } = sharedLease();
    const renewals: number[] = [];
    const lease = await acquire("first");
    const first = leasedDriver({
      ...lease,
      renew: async () => {
        renewals.push(Date.now());
        await lease.renew();
      },
    });
    await vi.advanceTimersByTimeAsync(RENEW_EVERY);
    await first.close();
    await vi.advanceTimersByTimeAsync(10 * RENEW_EVERY);
    expect(renewals).toHaveLength(1);
    const second = leasedDriver(await acquire("second"));
    await second.close();
  });
});

describe("refusing writes once closed", () => {
  it("refuses every write after close, so nothing is written without the lease", async () => {
    const { acquire } = sharedLease();
    const driver = leasedDriver(await acquire("first"));
    await driver.close();
    const closed = new Error("the driver is closed");
    const refusals = await Promise.allSettled([
      driver.sequence([new TextEncoder().encode("late")]),
      driver.writeIntegration(EMPTY),
      driver.writeCheckpoint(new TextEncoder().encode("late\n"), undefined),
      driver.collectGarbage(0n),
    ]);
    expect(refusals).toEqual(Array.from({ length: 4 }, () => ({ status: "rejected", reason: closed })));
  });
});

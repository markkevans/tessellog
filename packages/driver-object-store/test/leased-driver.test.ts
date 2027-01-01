import { LeaseLostError, type Lease } from "@tessellog/appender/internal";
import { rootHash } from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLeasedDriver, createMemoryCoordinator, createMemoryObjectStore } from "../src/index.js";

const DURATION = 60_000;
const RENEW_EVERY = 20_000;
const LOST = new Error("lost the single-writer lease");

const failingRenewals = (lease: Lease, failures: { remaining: number }): Lease => ({
  ...lease,
  renew: async () => {
    if (failures.remaining > 0) {
      failures.remaining -= 1;
      throw new Error("throttled");
    }
    await lease.renew();
  },
});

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
          throw new LeaseLostError();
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

const leasedDriver = (lease: Lease, onError: (error: unknown) => void = () => undefined) =>
  createLeasedDriver({
    objects: createMemoryObjectStore(),
    coordinator: createMemoryCoordinator(),
    lease,
    leaseDuration: DURATION,
    onError,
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
      Array.from({ length: 4 }, () => new LeaseLostError()),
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

describe("telling a lost lease from a renewal that failed for now", () => {
  it("keeps writing after a renewal fails for a passing reason, and reports the failure", async () => {
    vi.useFakeTimers();
    const { acquire } = sharedLease();
    const reported: unknown[] = [];
    const first = leasedDriver(failingRenewals(await acquire("first"), { remaining: 1 }), (error) => reported.push(error));
    await vi.advanceTimersByTimeAsync(2 * RENEW_EVERY);
    expect(await first.sequence([new TextEncoder().encode("a")])).toBe(0n);
    expect(reported).toEqual([new Error("throttled")]);
    await first.close();
  });

  it("refuses writes once no renewal has succeeded for a whole lease duration", async () => {
    vi.useFakeTimers();
    const { acquire } = sharedLease();
    const first = leasedDriver(failingRenewals(await acquire("first"), { remaining: 100 }));
    await vi.advanceTimersByTimeAsync(DURATION);
    await expect(first.sequence([new TextEncoder().encode("a")])).rejects.toEqual(LOST);
    await first.close();
  });

  it("passes on an integration's own renewal failure without giving up the lease", async () => {
    vi.useFakeTimers();
    const { acquire } = sharedLease();
    const first = leasedDriver(failingRenewals(await acquire("first"), { remaining: 1 }));
    await expect(first.writeIntegration(EMPTY)).rejects.toEqual(new Error("throttled"));
    await first.writeIntegration(EMPTY);
    await first.close();
  });
});

describe("reporting renewal failures by default", () => {
  it("logs a renewal that failed for now to the console when no onError is given", async () => {
    vi.useFakeTimers();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { acquire } = sharedLease();
      const first = createLeasedDriver({
        objects: createMemoryObjectStore(),
        coordinator: createMemoryCoordinator(),
        lease: failingRenewals(await acquire("first"), { remaining: 1 }),
        leaseDuration: DURATION,
      });
      await vi.advanceTimersByTimeAsync(RENEW_EVERY);
      expect(consoleError).toHaveBeenCalledWith("tessellog lease renewal failed", new Error("throttled"));
      await first.close();
    } finally {
      consoleError.mockRestore();
    }
  });
});

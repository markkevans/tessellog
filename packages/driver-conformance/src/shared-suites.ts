import { sha256 } from "@noble/hashes/sha2.js";
import type { AntispamStore, Coordinator, LogDriver, ObjectStore } from "@tessellog/appender";
import { describe, expect, it } from "vitest";
import { indexedEntries, indexedFrom } from "./sequenced.js";

export type ClosableDriver = LogDriver & { readonly close: () => Promise<void> };

export type LeaseTiming = { readonly clock: () => number; readonly leaseDuration: number };

export type RestartHarness = {
  readonly open: () => Promise<ClosableDriver>;
  readonly secondWriterError: string | RegExp;
  readonly cleanup: () => Promise<void>;
};

export type RestartSetup = () => Promise<RestartHarness>;

export type ExpiringLeaseHarness = {
  readonly open: (timing: LeaseTiming) => Promise<ClosableDriver>;
  readonly lostLeaseError: string | RegExp;
  readonly cleanup: () => Promise<void>;
};

export type ExpiringLeaseSetup = () => Promise<ExpiringLeaseHarness>;

export type SharedHarness<T> = {
  readonly subject: T;
  readonly another: () => Promise<T>;
  readonly cleanup: () => Promise<void>;
};

export type SharedSetup<T> = () => Promise<SharedHarness<T>>;

export type PayloadCoordinatorHarness = {
  readonly openWith: (payloads: (stored: ObjectStore) => ObjectStore) => Promise<Coordinator>;
  readonly missingBatchError: string | RegExp;
  readonly corruptBatchError: string | RegExp;
  readonly cleanup: () => Promise<void>;
};

export type PayloadCoordinatorSetup = () => Promise<PayloadCoordinatorHarness>;

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const EMPTY_INTEGRATION = { fromSize: 0n, size: 0n, rootHash: new Uint8Array(32), tiles: [], bundles: [] };

const using = async <H extends { readonly cleanup: () => Promise<void> }>(
  setup: () => Promise<H>,
  test: (harness: H) => Promise<void>,
): Promise<void> => {
  const harness = await setup();
  try {
    await test(harness);
  } finally {
    await harness.cleanup();
  }
};

const closing = async (driver: ClosableDriver, test: (driver: ClosableDriver) => Promise<void>): Promise<void> => {
  try {
    await test(driver);
  } finally {
    await driver.close();
  }
};

export const describeLogDriverRestarts = (name: string, setup: RestartSetup): void => {
  describe(`${name} keeps one writer across restarts`, () => {
    it("continues sequencing after reopening", () =>
      using(setup, async ({ open }) => {
        await closing(await open(), async (first) => {
          await first.sequence([bytes("a"), bytes("b")]);
        });
        await closing(await open(), async (second) => {
          expect(await second.sequence([bytes("c")])).toBe(2n);
          expect(indexedFrom(await second.readSequenced(0n), 0n)).toEqual(indexedEntries(0n, [bytes("a"), bytes("b"), bytes("c")]));
        });
      }));

    it("refuses a second writer while the first is open", () =>
      using(setup, async ({ open, secondWriterError }) => {
        await closing(await open(), async () => {
          await expect(open()).rejects.toThrow(secondWriterError);
        });
      }));

    it("accepts a new writer once the first has closed", () =>
      using(setup, async ({ open }) => {
        await closing(await open(), async (first) => {
          await first.sequence([bytes("a")]);
        });
        await closing(await open(), async (second) => {
          expect(await second.sequence([bytes("b")])).toBe(1n);
        });
      }));
  });
};

export const describeExpiringLease = (name: string, setup: ExpiringLeaseSetup): void => {
  describe(`${name} hands over an expired lease`, () => {
    it("lets a new writer take over an expired lease, and the old writer then fails", () =>
      using(setup, async ({ open, lostLeaseError }) => {
        const stale = await open({ leaseDuration: 1_000, clock: () => 0 });
        await closing(await open({ leaseDuration: 1_000, clock: () => 5_000 }), async () => {
          await expect(stale.writeIntegration(EMPTY_INTEGRATION)).rejects.toThrow(lostLeaseError);
        });
      }));
  });
};

export const describeSharedCoordinator = (name: string, setup: SharedSetup<Coordinator>): void => {
  describe(`${name} shares coordination state between instances`, () => {
    it("lets a second coordinator over the same storage continue where the first stopped", () =>
      using(setup, async ({ subject: first, another }) => {
        const root = new Uint8Array(32).fill(4);
        await first.sequence([bytes("a"), bytes("b")]);
        await first.advanceTreeState(0n, { size: 2n, rootHash: root });
        const second = await another();
        expect(await second.sequence([bytes("c")])).toBe(2n);
        expect(indexedFrom(await second.readSequenced(0n), 0n)).toEqual(indexedEntries(0n, [bytes("a"), bytes("b"), bytes("c")]));
        expect(await second.readTreeState()).toEqual({ size: 2n, rootHash: root });
      }));
  });
};

const withStoredEntries =
  (stored: Uint8Array | undefined) =>
  (payloads: ObjectStore): ObjectStore => ({ ...payloads, get: async () => stored });

export const describePayloadCoordinator = (name: string, setup: PayloadCoordinatorSetup): void => {
  describe(`${name} refuses damaged sequenced batches`, () => {
    it("fails when a batch's stored entries are missing", () =>
      using(setup, async ({ openWith, missingBatchError }) => {
        const coordinator = await openWith(withStoredEntries(undefined));
        await coordinator.sequence([bytes("a")]);
        await expect(coordinator.readSequenced(0n)).rejects.toThrow(missingBatchError);
      }));

    it.each([
      ["an entry longer than the batch", Uint8Array.of(0, 0, 0, 9, 1)],
      ["a truncated length prefix", Uint8Array.of(0, 0)],
    ])("fails when a batch's stored entries hold %s", (_, stored) =>
      using(setup, async ({ openWith, corruptBatchError }) => {
        const coordinator = await openWith(withStoredEntries(stored));
        await coordinator.sequence([bytes("a")]);
        await expect(coordinator.readSequenced(0n)).rejects.toThrow(corruptBatchError);
      }),
    );
  });
};

const identity = (text: string): Uint8Array => sha256(bytes(text));

export const describeSharedAntispamStore = (name: string, setup: SharedSetup<AntispamStore>): void => {
  describe(`${name} shares antispam state between instances`, () => {
    it("lets a second store instance see recorded identities and progress", () =>
      using(setup, async ({ subject: first, another }) => {
        await first.record([{ identity: identity("a"), index: 4n }], 5n);
        const second = await another();
        expect(await second.lookup(identity("a"))).toBe(4n);
        expect(await second.followedSize()).toBe(5n);
      }));
  });
};

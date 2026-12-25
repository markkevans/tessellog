import { DeleteTableCommand, GetItemCommand, PutItemCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { ObjectStore } from "@tessellog/appender";
import {
  describeCoordinator,
  describePayloadCoordinator,
  describeSharedCoordinator,
} from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createDynamoCoordinator, createS3ObjectStore, createTessellogTable } from "../src/index.js";
import { flociDynamo, flociS3, freshBucket, freshTableName } from "./fixtures/floci.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

type FreshStores = {
  readonly dynamo: DynamoDBClient;
  readonly table: string;
  readonly payloads: ObjectStore;
  readonly cleanup: () => Promise<void>;
};

const freshStores = async (): Promise<FreshStores> => {
  const s3 = flociS3();
  const dynamo = flociDynamo();
  const cleanup = async (): Promise<void> => {
    s3.destroy();
    dynamo.destroy();
  };
  try {
    const table = freshTableName();
    await createTessellogTable({ client: dynamo, table });
    return { dynamo, table, payloads: createS3ObjectStore({ client: s3, bucket: await freshBucket(s3) }), cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

const withStores = async (test: (stores: FreshStores) => Promise<void>): Promise<void> => {
  const stores = await freshStores();
  try {
    await test(stores);
  } finally {
    await stores.cleanup();
  }
};

describeCoordinator("the DynamoDB coordinator on Floci", async () => {
  const { dynamo, table, payloads, cleanup } = await freshStores();
  return { subject: await createDynamoCoordinator({ client: dynamo, table, payloads }), cleanup };
});

describeSharedCoordinator("the DynamoDB coordinator on Floci", async () => {
  const { dynamo, table, payloads, cleanup } = await freshStores();
  const open = () => createDynamoCoordinator({ client: dynamo, table, payloads });
  return { subject: await open(), another: open, cleanup };
});

describePayloadCoordinator("the DynamoDB coordinator on Floci", async () => {
  const { dynamo, table, payloads, cleanup } = await freshStores();
  return {
    openWith: (wrap) => createDynamoCoordinator({ client: dynamo, table, payloads: wrap(payloads) }),
    missingBatchError: /^missing sequenced batch /,
    corruptBatchError: /^corrupt sequenced batch /,
    cleanup,
  };
});

const losingRaces = (dynamo: DynamoDBClient, times: number): (() => number) => {
  let attempts = 0;
  dynamo.middlewareStack.add(
    (next) => async (args) => {
      if (typeof args.input === "object" && args.input !== null && "TransactItems" in args.input) {
        attempts += 1;
        if (attempts <= times) {
          throw Object.assign(new Error("Transaction cancelled"), { name: "TransactionCanceledException" });
        }
      }
      return next(args);
    },
    { step: "initialize" },
  );
  return () => attempts;
};

describe("reading DynamoDB coordination state", () => {
  it("reads sequenced batches across result pages", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads, pageSize: 1 });
      await coordinator.sequence([bytes("a")]);
      await coordinator.sequence([bytes("b")]);
      await coordinator.sequence([bytes("c")]);
      expect(await coordinator.readSequenced(0n)).toEqual([
        { firstIndex: 0n, entries: [bytes("a")] },
        { firstIndex: 1n, entries: [bytes("b")] },
        { firstIndex: 2n, entries: [bytes("c")] },
      ]);
    }));

  it("passes on DynamoDB errors other than a lost race", () =>
    withStores(async ({ dynamo, payloads }) => {
      await expect(
        createDynamoCoordinator({ client: dynamo, table: "tessellog-table-that-does-not-exist", payloads }),
      ).rejects.toMatchObject({ name: "ResourceNotFoundException" });
    }));
});

const recordingPuts = (payloads: ObjectStore, keys: string[]): ObjectStore => ({
  ...payloads,
  put: async (key, data) => {
    keys.push(key);
    await payloads.put(key, data);
  },
});

describe("forgetting integrated batches in DynamoDB", () => {
  it("deletes each fully integrated batch's item and entries, and keeps the rest", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const keys: string[] = [];
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads: recordingPuts(payloads, keys) });
      await coordinator.sequence([bytes("a")]);
      await coordinator.sequence([bytes("b"), bytes("c")]);
      await coordinator.forgetSequencedBefore(1n);
      const itemAt = async (sk: string) =>
        (await dynamo.send(new GetItemCommand({ TableName: table, Key: { pk: { S: "batch" }, sk: { N: sk } }, ConsistentRead: true }))).Item;
      expect([await itemAt("0"), (await itemAt("1")) === undefined]).toEqual([undefined, false]);
      expect([await payloads.get(keys[0] ?? ""), await payloads.get(keys[1] ?? "")]).toEqual([undefined, expect.any(Uint8Array)]);
    }));
});

describe("refusing damaged DynamoDB sequencing state", () => {
  it("refuses a batch reservation that doesn't record its payload's hash", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads });
      await payloads.put(".state/sequenced/unhashed", Uint8Array.of(0, 0, 0, 1, ...bytes("a")));
      await dynamo.send(
        new PutItemCommand({ TableName: table, Item: { pk: { S: "batch" }, sk: { N: "0" }, key: { S: ".state/sequenced/unhashed" }, count: { N: "1" } } }),
      );
      await expect(coordinator.readSequenced(0n)).rejects.toMatchObject({
        name: "ZodError",
        issues: [expect.objectContaining({ path: [0, "hash"], code: "invalid_type" })],
      });
    }));

  it("fails rather than restarting from zero when the counter item is damaged", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads });
      await dynamo.send(new PutItemCommand({ TableName: table, Item: { pk: { S: "counter" }, sk: { N: "0" } } }));
      await expect(coordinator.sequence([bytes("a")])).rejects.toMatchObject({
        name: "ZodError",
        issues: [expect.objectContaining({ path: ["next"], code: "invalid_type" })],
      });
      expect(await coordinator.readSequenced(0n)).toEqual([]);
    }));

  it.each(["-1", "1.5"])("fails rather than sequencing from a counter of %s", (next) =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads });
      await dynamo.send(new PutItemCommand({ TableName: table, Item: { pk: { S: "counter" }, sk: { N: "0" }, next: { N: next } } }));
      await expect(coordinator.sequence([bytes("a")])).rejects.toMatchObject({
        name: "ZodError",
        issues: [expect.objectContaining({ path: ["next", "N"], code: "invalid_format" })],
      });
    }),
  );

  it("stops retrying when a sequencing transaction fails for a reason other than a lost race", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads });
      const transactions: unknown[] = [];
      dynamo.middlewareStack.add(
        (next) => async (args) => {
          if (typeof args.input === "object" && args.input !== null && "TransactItems" in args.input) {
            transactions.push(args.input);
            throw Object.assign(new Error("Rate exceeded"), { name: "ThrottlingException" });
          }
          return next(args);
        },
        { step: "initialize" },
      );
      await expect(coordinator.sequence([bytes("a")])).rejects.toThrow("Rate exceeded");
      expect(transactions).toHaveLength(1);
    }));

  it("retries a lost race, and succeeds once the transaction goes through", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads, reserveBackoffMs: 0 });
      losingRaces(dynamo, 2);
      expect(await coordinator.sequence([bytes("a")])).toBe(0n);
    }));

  it("gives up after a bounded number of lost races, with a clear error", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads, reserveAttempts: 3, reserveBackoffMs: 0 });
      const attempts = losingRaces(dynamo, Number.POSITIVE_INFINITY);
      await expect(coordinator.sequence([bytes("a")])).rejects.toThrow(
        "could not reserve indices after 3 attempts: another writer keeps winning, or DynamoDB is throttling",
      );
      expect(attempts()).toBe(3);
    }));

  it("spreads out retries, so many writers racing at once all get through", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads });
      const firsts = await Promise.all(Array.from({ length: 30 }, (_, i) => coordinator.sequence([bytes(`entry ${i}`)])));
      expect([...firsts].sort((a, b) => Number(a - b))).toEqual(Array.from({ length: 30 }, (_, i) => BigInt(i)));
    }), 60_000);

  it("waits longer after each lost race", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads, reserveAttempts: 4, reserveBackoffMs: 25 });
      losingRaces(dynamo, Number.POSITIVE_INFINITY);
      const started = performance.now();
      await expect(coordinator.sequence([bytes("a")])).rejects.toThrow("could not reserve indices after 4 attempts");
      expect(performance.now() - started).toBeGreaterThanOrEqual((25 + 50 + 100) / 2);
    }));

  it("passes on errors other than a lost race when sequencing and advancing", () =>
    withStores(async ({ dynamo, table, payloads }) => {
      const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads });
      await dynamo.send(new DeleteTableCommand({ TableName: table }));
      await expect(coordinator.sequence([bytes("a")])).rejects.toMatchObject({ name: "ResourceNotFoundException" });
      await expect(
        coordinator.advanceTreeState(0n, { size: 1n, rootHash: new Uint8Array(32) }),
      ).rejects.toMatchObject({ name: "ResourceNotFoundException" });
    }));
});

import { DeleteTableCommand, PutItemCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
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

describe("refusing damaged DynamoDB sequencing state", () => {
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

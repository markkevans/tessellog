import { DeleteTableCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { describeExpiringLease, describeLogDriver, describeLogDriverRestarts } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createS3ObjectStore, createTessellogTable, openAwsDriver, type AwsDriverOptions } from "../src/index.js";
import { flociDynamo, flociS3, freshBucket, freshLockedBucket, freshTableName } from "./fixtures/floci.js";

type FreshLog = {
  readonly options: AwsDriverOptions;
  readonly dynamo: DynamoDBClient;
  readonly table: string;
  readonly cleanup: () => Promise<void>;
};

const freshLog = async (bucketIn: typeof freshBucket = freshBucket): Promise<FreshLog> => {
  const s3 = flociS3();
  const dynamo = flociDynamo();
  const cleanup = async (): Promise<void> => {
    s3.destroy();
    dynamo.destroy();
  };
  try {
    const table = freshTableName();
    await createTessellogTable({ client: dynamo, table });
    return { options: { s3, bucket: await bucketIn(s3), dynamo, table }, dynamo, table, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

const withLog = async (test: (log: FreshLog) => Promise<void>): Promise<void> => {
  const log = await freshLog();
  try {
    await test(log);
  } finally {
    await log.cleanup();
  }
};

describeLogDriver("the AWS driver on Floci", async () => {
  const { options, cleanup } = await freshLog();
  const driver = await openAwsDriver(options);
  return {
    driver,
    cleanup: async () => {
      try {
        await driver.close();
      } finally {
        await cleanup();
      }
    },
  };
});

describeLogDriver("the AWS driver on a bucket with S3 Object Lock in compliance mode", async () => {
  const { options, cleanup } = await freshLog(freshLockedBucket);
  const driver = await openAwsDriver(options);
  return {
    driver,
    cleanup: async () => {
      try {
        await driver.close();
      } finally {
        await cleanup();
      }
    },
  };
});

describeLogDriverRestarts("the AWS driver on Floci", async () => {
  const { options, cleanup } = await freshLog();
  return { open: () => openAwsDriver(options), secondWriterError: "log is held by another writer", cleanup };
});

describeExpiringLease("the AWS driver on Floci", async () => {
  const { options, cleanup } = await freshLog();
  return {
    open: (timing) => openAwsDriver({ ...options, ...timing }),
    lostLeaseError: "lost the single-writer lease",
    cleanup,
  };
});

describe("surfacing DynamoDB failures from the AWS driver", () => {
  it("treats a renewal that fails for any reason as a lost lease, keeping DynamoDB's error as the cause", () =>
    withLog(async ({ options, dynamo, table }) => {
      const driver = await openAwsDriver(options);
      await dynamo.send(new DeleteTableCommand({ TableName: table }));
      await expect(
        driver.writeIntegration({ fromSize: 0n, size: 0n, rootHash: new Uint8Array(32), tiles: [], bundles: [] }),
      ).rejects.toMatchObject({ message: "lost the single-writer lease", cause: { name: "ResourceNotFoundException" } });
      await expect(driver.close()).rejects.toMatchObject({ name: "ResourceNotFoundException" });
    }));
});

describe("keeping partial tiles in a locked bucket", () => {
  it("leaves partial tiles in place when collecting garbage, if asked to", () =>
    withLog(async ({ options }) => {
      const objects = createS3ObjectStore({ client: options.s3, bucket: options.bucket });
      await objects.put("tile/0/000.p/1", new Uint8Array(32));
      const driver = await openAwsDriver({ ...options, keepPartialTiles: true });
      try {
        await driver.sequence(Array.from({ length: 256 }, (_, i) => new TextEncoder().encode(`e${i}`)));
        await driver.collectGarbage(256n);
        expect([await objects.get("tile/0/000.p/1"), await driver.readSequenced(0n)]).toEqual([new Uint8Array(32), []]);
      } finally {
        await driver.close();
      }
    }));
});

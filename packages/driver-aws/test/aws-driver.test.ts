import { DeleteTableCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { describeExpiringLease, describeLogDriver, describeLogDriverRestarts } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createTessellogTable, openAwsDriver, type AwsDriverOptions } from "../src/index.js";
import { flociDynamo, flociS3, freshBucket, freshTableName } from "./fixtures/floci.js";

type FreshLog = {
  readonly options: AwsDriverOptions;
  readonly dynamo: DynamoDBClient;
  readonly table: string;
  readonly cleanup: () => Promise<void>;
};

const freshLog = async (): Promise<FreshLog> => {
  const s3 = flociS3();
  const dynamo = flociDynamo();
  const cleanup = async (): Promise<void> => {
    s3.destroy();
    dynamo.destroy();
  };
  try {
    const table = freshTableName();
    await createTessellogTable({ client: dynamo, table });
    return { options: { s3, bucket: await freshBucket(s3), dynamo, table }, dynamo, table, cleanup };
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
  it("passes on DynamoDB errors other than a held lease", () =>
    withLog(async ({ options, dynamo, table }) => {
      const driver = await openAwsDriver(options);
      await dynamo.send(new DeleteTableCommand({ TableName: table }));
      await expect(
        driver.writeIntegration({ fromSize: 0n, size: 0n, rootHash: new Uint8Array(32), tiles: [], bundles: [] }),
      ).rejects.toMatchObject({ name: "ResourceNotFoundException" });
      await expect(driver.close()).rejects.toMatchObject({ name: "ResourceNotFoundException" });
    }));
});

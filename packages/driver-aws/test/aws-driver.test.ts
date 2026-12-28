import { DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { describeExpiringLease, describeLogDriver, describeLogDriverRestarts } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createS3ObjectStore, openAwsDriver } from "../src/index.js";
import { freshAws, freshBucket, freshLockedBucket, withAws } from "./fixtures/floci.js";

const BUCKETS: readonly (readonly [string, typeof freshBucket])[] = [
  ["Floci", freshBucket],
  ["a bucket with S3 Object Lock in compliance mode", freshLockedBucket],
];

BUCKETS.forEach(([where, bucket]) => {
  describeLogDriver(`the AWS driver on ${where}`, async () => {
    const { cleanup, ...options } = await freshAws({ bucket });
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
});

describeLogDriverRestarts("the AWS driver on Floci", async () => {
  const { cleanup, ...options } = await freshAws();
  return { open: () => openAwsDriver(options), secondWriterError: "log is held by another writer", cleanup };
});

describeExpiringLease("the AWS driver on Floci", async () => {
  const { cleanup, ...options } = await freshAws();
  return {
    open: (timing) => openAwsDriver({ ...options, ...timing }),
    lostLeaseError: "lost the single-writer lease",
    cleanup,
  };
});

describe("surfacing DynamoDB failures from the AWS driver", () => {
  it("passes on a renewal that fails for a reason other than a lost lease", () =>
    withAws(async (aws) => {
      const driver = await openAwsDriver(aws);
      await aws.dynamo.send(new DeleteTableCommand({ TableName: aws.table }));
      await expect(
        driver.writeIntegration({ fromSize: 0n, size: 0n, rootHash: new Uint8Array(32), tiles: [], bundles: [] }),
      ).rejects.toMatchObject({ name: "ResourceNotFoundException" });
      await expect(driver.close()).rejects.toMatchObject({ name: "ResourceNotFoundException" });
    }));
});

describe("keeping partial tiles in a locked bucket", () => {
  it("leaves partial tiles in place when collecting garbage, if asked to", () =>
    withAws(async (aws) => {
      const objects = createS3ObjectStore({ client: aws.s3, bucket: aws.bucket });
      await objects.put("tile/0/000.p/1", new Uint8Array(32));
      const driver = await openAwsDriver({ ...aws, keepPartialTiles: true });
      try {
        await driver.sequence(Array.from({ length: 256 }, (_, i) => new TextEncoder().encode(`e${i}`)));
        await driver.collectGarbage(256n);
        expect([await objects.get("tile/0/000.p/1"), await driver.readSequenced(0n)]).toEqual([new Uint8Array(32), []]);
      } finally {
        await driver.close();
      }
    }));
});

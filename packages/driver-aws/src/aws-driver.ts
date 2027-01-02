import type { BundleAddress } from "@tessellog/core";
import type { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { S3Client } from "@aws-sdk/client-s3";
import { createLeasedDriver, DEFAULT_LEASE_DURATION_MS, type LeasedDriver } from "@tessellog/driver-object-store";
import { requireLogFormat } from "@tessellog/driver-object-store/internal";
import { createDynamoCoordinator } from "./dynamo-coordinator.js";
import { acquireLease } from "./lease.js";
import { createS3ObjectStore } from "./s3-object-store.js";

export type AwsDriverOptions = {
  readonly s3: S3Client;
  readonly bucket: string;
  readonly dynamo: DynamoDBClient;
  readonly table: string;
  readonly leaseDuration?: number;
  readonly clock?: () => number;
  readonly entriesPath?: (address: BundleAddress) => string;
  readonly keepPartialTiles?: boolean;
  readonly onError?: (error: unknown) => void;
};

export type AwsDriver = LeasedDriver;

export const openAwsDriver = async ({
  s3,
  bucket,
  dynamo,
  table,
  leaseDuration = DEFAULT_LEASE_DURATION_MS,
  clock = Date.now,
  entriesPath,
  keepPartialTiles,
  onError,
}: AwsDriverOptions): Promise<AwsDriver> => {
  const objects = createS3ObjectStore({ client: s3, bucket });
  const coordinator = await createDynamoCoordinator({ client: dynamo, table, payloads: objects });
  const lease = await acquireLease({ client: dynamo, table, duration: leaseDuration, clock });
  await requireLogFormat(objects, `s3://${bucket}`).catch(async (error: unknown) => {
    await lease.release();
    throw error;
  });
  return createLeasedDriver({ objects, coordinator, lease, leaseDuration, clock, onError, entriesPath, keepPartialTiles });
};

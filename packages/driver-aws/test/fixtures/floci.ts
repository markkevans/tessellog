import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { createTessellogTable } from "../../src/index.js";
import { CreateBucketCommand, PutObjectLockConfigurationCommand, S3Client } from "@aws-sdk/client-s3";

const ENDPOINT = process.env["FLOCI_ENDPOINT"] ?? "http://127.0.0.1:4566";

const clientConfig = {
  endpoint: ENDPOINT,
  region: "us-east-1",
  credentials: { accessKeyId: "test", secretAccessKey: "test" },
} as const;

export const flociS3 = (): S3Client => new S3Client({ ...clientConfig, forcePathStyle: true });

export const freshBucket = async (client: S3Client): Promise<string> => {
  const bucket = `tessellog-${randomUUID()}`;
  await client.send(new CreateBucketCommand({ Bucket: bucket }));
  return bucket;
};

export const freshLockedBucket = async (client: S3Client): Promise<string> => {
  const bucket = `tessellog-locked-${randomUUID()}`;
  await client.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }));
  await client.send(
    new PutObjectLockConfigurationCommand({
      Bucket: bucket,
      ObjectLockConfiguration: { ObjectLockEnabled: "Enabled", Rule: { DefaultRetention: { Mode: "COMPLIANCE", Days: 1 } } },
    }),
  );
  return bucket;
};

export const flociDynamo = (): DynamoDBClient => new DynamoDBClient(clientConfig);

export const freshTableName = (): string => `tessellog-${randomUUID()}`;

export type Aws = {
  readonly s3: S3Client;
  readonly bucket: string;
  readonly dynamo: DynamoDBClient;
  readonly table: string;
  readonly cleanup: () => Promise<void>;
};

export const freshAws = async ({ bucket = freshBucket }: { readonly bucket?: typeof freshBucket } = {}): Promise<Aws> => {
  const s3 = flociS3();
  const dynamo = flociDynamo();
  const cleanup = async (): Promise<void> => {
    s3.destroy();
    dynamo.destroy();
  };
  try {
    const table = freshTableName();
    await createTessellogTable({ client: dynamo, table });
    return { s3, bucket: await bucket(s3), dynamo, table, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

export const withAws = async (test: (aws: Aws) => Promise<void>): Promise<void> => {
  const aws = await freshAws();
  try {
    await test(aws);
  } finally {
    await aws.cleanup();
  }
};

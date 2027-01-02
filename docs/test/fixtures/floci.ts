import { CreateAliasCommand, CreateKeyCommand, DeleteAliasCommand, KMSClient, NotFoundException, type KeySpec } from "@aws-sdk/client-kms";
import { DeleteTableCommand, DynamoDBClient, ResourceNotFoundException } from "@aws-sdk/client-dynamodb";
import { DeleteBucketCommand, DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { vi } from "vitest";

export const ENDPOINT = process.env["FLOCI_ENDPOINT"] ?? "http://127.0.0.1:4566";

const flociConfig = (region: string) => ({ endpoint: ENDPOINT, region, credentials: { accessKeyId: "test", secretAccessKey: "test" } });

export const useFloci = (): void => {
  vi.stubEnv("AWS_PROFILE", undefined);
  vi.stubEnv("AWS_ENDPOINT_URL", ENDPOINT);
  vi.stubEnv("AWS_ACCESS_KEY_ID", "test");
  vi.stubEnv("AWS_SECRET_ACCESS_KEY", "test");
};

export const kmsKeyWithAlias = async (alias: string, keySpec: KeySpec): Promise<void> => {
  const client = new KMSClient(flociConfig("eu-west-2"));
  try {
    const { KeyMetadata } = await client.send(new CreateKeyCommand({ KeyUsage: "SIGN_VERIFY", KeySpec: keySpec }));
    await client.send(new DeleteAliasCommand({ AliasName: alias })).catch((error: unknown) => {
      if (!(error instanceof NotFoundException)) throw error;
    });
    await client.send(new CreateAliasCommand({ AliasName: alias, TargetKeyId: KeyMetadata?.KeyId }));
  } finally {
    client.destroy();
  }
};

export const flociS3 = (region: string): S3Client => new S3Client({ ...flociConfig(region), forcePathStyle: true });

export const flociDynamo = (region: string): DynamoDBClient => new DynamoDBClient(flociConfig(region));

export const removeBucket = async (s3: S3Client, bucket: string): Promise<void> => {
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket })).catch(() => undefined);
  if (listed === undefined) {
    return;
  }
  const keys = (listed.Contents ?? []).flatMap(({ Key }) => (Key === undefined ? [] : [{ Key }]));
  await (keys.length === 0 ? Promise.resolve() : s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } })));
  await (listed.IsTruncated === true ? removeBucket(s3, bucket) : s3.send(new DeleteBucketCommand({ Bucket: bucket })));
};

export const removeTable = (dynamo: DynamoDBClient, table: string): Promise<unknown> =>
  dynamo.send(new DeleteTableCommand({ TableName: table })).catch((error: unknown) => {
    if (!(error instanceof ResourceNotFoundException)) throw error;
  });

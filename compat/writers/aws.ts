import { randomUUID } from "node:crypto";
import { DeleteTableCommand, DynamoDBClient, PutItemCommand, ScanCommand, type AttributeValue } from "@aws-sdk/client-dynamodb";
import { CreateBucketCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createDynamoAntispamStore, createTessellogTable, openAwsDriver } from "@tessellog/driver-aws";
import { z } from "zod";
import { writeAntispam, writeLog } from "./log.js";

const ENDPOINT = process.env["FLOCI_ENDPOINT"] ?? "http://127.0.0.1:4566";
const config = { endpoint: ENDPOINT, region: "us-east-1", credentials: { accessKeyId: "test", secretAccessKey: "test" } };

const Attribute = z.union([z.strictObject({ S: z.string() }), z.strictObject({ N: z.string() }), z.strictObject({ B: z.base64() })]);
const Item = z.record(z.string(), Attribute);

export const AwsDump = z.strictObject({ objects: z.record(z.string(), z.base64()), items: z.array(Item) });

export type AwsDump = z.infer<typeof AwsDump>;

export type Aws = {
  readonly s3: S3Client;
  readonly bucket: string;
  readonly dynamo: DynamoDBClient;
  readonly table: string;
};

export const withFreshAws = async <T>(use: (aws: Aws) => Promise<T>): Promise<T> => {
  const s3 = new S3Client({ ...config, forcePathStyle: true });
  const dynamo = new DynamoDBClient(config);
  const aws = { s3, dynamo, bucket: `compat-${randomUUID()}`, table: `compat-${randomUUID()}` };
  try {
    await s3.send(new CreateBucketCommand({ Bucket: aws.bucket }));
    await createTessellogTable({ client: dynamo, table: aws.table });
    return await use(aws);
  } finally {
    await dynamo.send(new DeleteTableCommand({ TableName: aws.table })).catch(() => undefined);
    s3.destroy();
    dynamo.destroy();
  }
};

export const openLog = (aws: Aws) => openAwsDriver({ s3: aws.s3, bucket: aws.bucket, dynamo: aws.dynamo, table: aws.table });

export const writeAwsStores = async (aws: Aws): Promise<void> => {
  const driver = await openLog(aws);
  try {
    await writeLog(driver);
  } finally {
    await driver.close();
  }
  await writeAntispam(await createDynamoAntispamStore({ client: aws.dynamo, table: aws.table }));
};

const keysIn = async (s3: S3Client, bucket: string, token?: string): Promise<readonly string[]> => {
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
  const keys = (listed.Contents ?? []).flatMap(({ Key }) => (Key === undefined ? [] : [Key]));
  return listed.IsTruncated === true ? [...keys, ...(await keysIn(s3, bucket, listed.NextContinuationToken))] : keys;
};

const itemsIn = async (dynamo: DynamoDBClient, table: string, start?: Record<string, AttributeValue>): Promise<readonly Record<string, AttributeValue>[]> => {
  const scanned = await dynamo.send(new ScanCommand({ TableName: table, ConsistentRead: true, ExclusiveStartKey: start }));
  const items = scanned.Items ?? [];
  return scanned.LastEvaluatedKey === undefined ? items : [...items, ...(await itemsIn(dynamo, table, scanned.LastEvaluatedKey))];
};

const toJson = (value: AttributeValue): z.infer<typeof Attribute> => {
  if (value.S !== undefined) return { S: value.S };
  if (value.N !== undefined) return { N: value.N };
  if (value.B !== undefined) return { B: Buffer.from(value.B).toString("base64") };
  throw new Error(`the dump can't hold the attribute ${JSON.stringify(value)}`);
};

const fromJson = (value: z.infer<typeof Attribute>): AttributeValue =>
  "B" in value ? { B: new Uint8Array(Buffer.from(value.B, "base64")) } : value;

const text = (attribute: z.infer<typeof Attribute> | undefined): string | undefined =>
  attribute !== undefined && "S" in attribute ? attribute.S : undefined;

const number = (attribute: z.infer<typeof Attribute> | undefined): string | undefined =>
  attribute !== undefined && "N" in attribute ? attribute.N : undefined;

const stableKeys = (items: readonly z.infer<typeof Item>[]): ReadonlyMap<string, string> =>
  new Map(
    items.flatMap((item) => {
      const key = text(item["key"]);
      const sk = number(item["sk"]);
      return text(item["pk"]) === "batch" && key !== undefined && sk !== undefined ? [[key, `.state/sequenced/batch-${sk}`] as const] : [];
    }),
  );

const sortKey = (item: z.infer<typeof Item>): string => JSON.stringify([item["pk"], item["sk"]]);

export const dumpAws = async (aws: Aws): Promise<AwsDump> => {
  const items = (await itemsIn(aws.dynamo, aws.table))
    .filter((item) => item["pk"]?.S !== "lease")
    .map((item) => Object.fromEntries(Object.entries(item).map(([name, value]) => [name, toJson(value)] as const)));
  const renamed = stableKeys(items);
  const rename = (key: string): string => renamed.get(key) ?? key;
  const objects = await Promise.all(
    (await keysIn(aws.s3, aws.bucket)).map(async (key) => {
      const body = await (await aws.s3.send(new GetObjectCommand({ Bucket: aws.bucket, Key: key }))).Body?.transformToByteArray();
      return [rename(key), Buffer.from(body ?? []).toString("base64")] as const;
    }),
  );
  return {
    objects: Object.fromEntries([...objects].sort(([a], [b]) => a.localeCompare(b))),
    items: items
      .map((item) => {
        const key = text(item["key"]);
        return key === undefined ? item : { ...item, key: { S: rename(key) } };
      })
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
  };
};

export const loadAws = async (aws: Aws, dump: AwsDump): Promise<void> => {
  await Promise.all(
    Object.entries(dump.objects).map(([key, body]) =>
      aws.s3.send(new PutObjectCommand({ Bucket: aws.bucket, Key: key, Body: new Uint8Array(Buffer.from(body, "base64")) })),
    ),
  );
  await Promise.all(
    dump.items.map((item) =>
      aws.dynamo.send(new PutItemCommand({ TableName: aws.table, Item: Object.fromEntries(Object.entries(item).map(([name, value]) => [name, fromJson(value)] as const)) })),
    ),
  );
};

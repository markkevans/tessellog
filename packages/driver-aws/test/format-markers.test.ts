import { GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";
import { createDynamoAntispamStore, openAwsDriver } from "../src/index.js";
import { withAws, type Aws } from "./fixtures/floci.js";

const bucketMarker = async ({ s3, bucket }: Aws): Promise<string | undefined> =>
  (await s3.send(new GetObjectCommand({ Bucket: bucket, Key: ".state/format" }))).Body?.transformToString();

const markBucket = ({ s3, bucket }: Aws, marker: string) => s3.send(new PutObjectCommand({ Bucket: bucket, Key: ".state/format", Body: marker }));

const FORMAT_KEY = { pk: { S: "format#antispam" }, sk: { N: "0" } };

const tableMarker = async ({ dynamo, table }: Aws): Promise<string | undefined> =>
  (await dynamo.send(new GetItemCommand({ TableName: table, Key: FORMAT_KEY, ConsistentRead: true }))).Item?.["marker"]?.S;

const markTable = ({ dynamo, table }: Aws, marker: string) =>
  dynamo.send(new PutItemCommand({ TableName: table, Item: { ...FORMAT_KEY, marker: { S: marker } } }));

const openDriver = (aws: Aws) => openAwsDriver({ s3: aws.s3, bucket: aws.bucket, dynamo: aws.dynamo, table: aws.table });

describe("the AWS log's format marker", () => {
  it("is written to the bucket when the log is created, and lets it open again", () =>
    withAws(async (aws) => {
      await (await openDriver(aws)).close();
      await (await openDriver(aws)).close();
      expect(await bucketMarker(aws)).toBe("tessellog log format 1\n");
    }), 30_000);

  it("refuses a log in a newer format, and gives up the lease so the log can be opened once it's fixed", () =>
    withAws(async (aws) => {
      await markBucket(aws, "tessellog log format 2\n");
      await expect(openDriver(aws)).rejects.toEqual(
        new Error(`s3://${aws.bucket} is in tessellog log format 2, written by a newer tessellog: this release reads format 1`),
      );
      await markBucket(aws, "tessellog log format 1\n");
      await (await openDriver(aws)).close();
    }), 30_000);

  it("refuses a marker that isn't a log's", () =>
    withAws(async (aws) => {
      await markBucket(aws, "tessellog antispam format 1\n");
      await expect(openDriver(aws)).rejects.toEqual(
        new Error(`s3://${aws.bucket} has a format marker that isn't a tessellog log store's: .state/format`),
      );
    }), 30_000);
});

describe("the DynamoDB antispam store's format marker", () => {
  it("is written to the table when the store is created, and lets it open again", () =>
    withAws(async (aws) => {
      await createDynamoAntispamStore({ client: aws.dynamo, table: aws.table });
      await createDynamoAntispamStore({ client: aws.dynamo, table: aws.table });
      expect(await tableMarker(aws)).toBe("tessellog antispam format 1\n");
    }), 30_000);

  it("refuses a store in a newer format", () =>
    withAws(async (aws) => {
      await markTable(aws, "tessellog antispam format 2\n");
      await expect(createDynamoAntispamStore({ client: aws.dynamo, table: aws.table })).rejects.toEqual(
        new Error(`DynamoDB table ${aws.table} is in tessellog antispam format 2, written by a newer tessellog: this release reads format 1`),
      );
    }), 30_000);

  it("refuses a marker item that doesn't hold text", () =>
    withAws(async (aws) => {
      await aws.dynamo.send(new PutItemCommand({ TableName: aws.table, Item: { ...FORMAT_KEY, marker: { N: "1" } } }));
      await expect(createDynamoAntispamStore({ client: aws.dynamo, table: aws.table })).rejects.toEqual(
        new Error(`DynamoDB table ${aws.table} has a format marker that isn't a tessellog antispam store's: the item format#antispam`),
      );
    }), 30_000);

  it("refuses a marker that isn't an antispam store's", () =>
    withAws(async (aws) => {
      await markTable(aws, "tessellog log format 1\n");
      await expect(createDynamoAntispamStore({ client: aws.dynamo, table: aws.table })).rejects.toEqual(
        new Error(`DynamoDB table ${aws.table} has a format marker that isn't a tessellog antispam store's: the item format#antispam`),
      );
    }), 30_000);
});

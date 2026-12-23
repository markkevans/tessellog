import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { generateNoteKey, parseSignerKey, parseVerifierKey, type Result } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { prepareAwsLog, startAwsLog, type AwsLog, type AwsLogOptions } from "../src/index.js";

const ENDPOINT = process.env["FLOCI_ENDPOINT"] ?? "http://127.0.0.1:4566";
const ORIGIN = "example.com/aws-log";
const config = {
  endpoint: ENDPOINT,
  region: "us-east-1",
  credentials: { accessKeyId: "test", secretAccessKey: "test" },
};

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

type Resources = {
  readonly s3: S3Client;
  readonly dynamo: DynamoDBClient;
  readonly bucket: string;
  readonly table: string;
};

const withResources = async (test: (resources: Resources) => Promise<void>): Promise<void> => {
  const name = `tessellog-example-${randomUUID()}`;
  const s3 = new S3Client({ ...config, forcePathStyle: true });
  const dynamo = new DynamoDBClient(config);
  try {
    await test({ s3, dynamo, bucket: name, table: name });
  } finally {
    s3.destroy();
    dynamo.destroy();
  }
};

const logOptions = (resources: Resources, signerKey: string): AwsLogOptions => ({
  ...resources,
  signer: unwrap(parseSignerKey(signerKey)),
  port: 0,
  appender: { checkpointInterval: 50 },
});

const withPreparedLog = (test: (options: AwsLogOptions, verifierKey: string) => Promise<void>): Promise<void> =>
  withResources(async (resources) => {
    await prepareAwsLog(resources);
    const { signerKey, verifierKey } = unwrap(generateNoteKey({ name: ORIGIN }));
    await test(logOptions(resources, signerKey), verifierKey);
  });

const running = async <T>(options: AwsLogOptions, test: (log: AwsLog) => Promise<T>): Promise<T> => {
  const log = await startAwsLog(options);
  try {
    return await test(log);
  } finally {
    await log.close();
  }
};

const add = async (log: AwsLog, text: string): Promise<bigint> => {
  const response = await fetch(new URL("add", log.url), { method: "POST", body: text });
  expect(response.status).toBe(200);
  return BigInt(await response.text());
};

describe("a log service on S3 and DynamoDB", () => {
  it("adds entries through the service and proves them by reading S3 directly", () =>
    withPreparedLog(async (options, verifierKey) => {
      const texts = ["alpha", "bravo", "charlie"];
      const indices = await running(options, (log) => Promise.all(texts.map((text) => add(log, text))));
      const client = createLogClient({
        fetcher: createHttpFetcher({ baseUrl: `${ENDPOINT}/${options.bucket}/` }),
        origin: ORIGIN,
        logVerifier: unwrap(parseVerifierKey(verifierKey)),
      });
      const { checkpoint } = unwrap(await client.latestCheckpoint());
      expect(checkpoint.size).toBe(3n);
      const proofs = await Promise.all(
        texts.map((text, i) =>
          client.proveInclusion({ entry: new TextEncoder().encode(text), index: indices[i] ?? -1n, checkpoint }),
        ),
      );
      expect(proofs.filter(({ ok }) => !ok)).toEqual([]);
    }));

  it("refuses to start a second writer while the first holds the lease", () =>
    withPreparedLog(async (options) => {
      await running(options, async () => {
        await expect(startAwsLog(options)).rejects.toThrow("log is held by another writer");
      });
      await running(options, async (second) => {
        expect(await add(second, "after takeover")).toBe(0n);
      });
    }));

  it("prepares the bucket and table idempotently, leaving a working log", () =>
    withResources(async (resources) => {
      await prepareAwsLog(resources);
      await prepareAwsLog(resources);
      const { signerKey } = unwrap(generateNoteKey({ name: ORIGIN }));
      await running(logOptions(resources, signerKey), async (log) => {
        expect(await add(log, "alpha")).toBe(0n);
      });
    }));

  it("reports a table it cannot create", () =>
    withResources(async (resources) => {
      await expect(prepareAwsLog({ ...resources, table: "!" })).rejects.toMatchObject({ name: "ValidationException" });
    }));

  it("reports a bucket it cannot check, such as when S3 is unreachable", () =>
    withResources(async (resources) => {
      const unreachable = new S3Client({ ...config, endpoint: "http://127.0.0.1:1", forcePathStyle: true, maxAttempts: 1 });
      try {
        await expect(prepareAwsLog({ ...resources, s3: unreachable })).rejects.toThrow(/ECONNREFUSED/);
      } finally {
        unreachable.destroy();
      }
    }));
});

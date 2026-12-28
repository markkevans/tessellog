import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DeleteTableCommand, DynamoDBClient, ResourceNotFoundException } from "@aws-sdk/client-dynamodb";
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { createTessellogTable } from "@tessellog/driver-aws";
import { generateNoteKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { EVIDENCE_BUCKET, LOG_BUCKET, TABLE } from "../snippets/web-app-audit/aws.js";

const docs = fileURLToPath(new URL("..", import.meta.url));
const tsx = join(docs, "node_modules", ".bin", "tsx");
const serverScript = join(docs, "snippets", "web-app-audit", "server.ts");
const prepareScript = join(docs, "snippets", "web-app-audit", "prepare.ts");
const ENDPOINT = process.env["FLOCI_ENDPOINT"] ?? "http://127.0.0.1:4566";
const awsConfig = { endpoint: ENDPOINT, region: "us-east-1", credentials: { accessKeyId: "test", secretAccessKey: "test" } };
const s3 = new S3Client({ ...awsConfig, forcePathStyle: true });
const dynamo = new DynamoDBClient(awsConfig);

const removeBucket = async (bucket: string): Promise<void> => {
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket })).catch(() => undefined);
  if (listed === undefined) {
    return;
  }
  const keys = (listed.Contents ?? []).flatMap(({ Key }) => (Key === undefined ? [] : [{ Key }]));
  await (keys.length === 0 ? Promise.resolve() : s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } })));
  await (listed.IsTruncated === true ? removeBucket(bucket) : s3.send(new DeleteBucketCommand({ Bucket: bucket })));
};

const removeTable = (): Promise<unknown> =>
  dynamo.send(new DeleteTableCommand({ TableName: TABLE })).catch((error: unknown) => {
    if (!(error instanceof ResourceNotFoundException)) throw error;
  });

const emulatedAws = (endpoint: string): NodeJS.ProcessEnv => {
  const { AWS_PROFILE: _, ...inherited } = process.env;
  return { ...inherited, AWS_ENDPOINT_URL: endpoint, AWS_REGION: "us-east-1", AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test" };
};

const prepare = async (endpoint: string): Promise<number | null> => {
  const run = spawn(tsx, [prepareScript], { env: emulatedAws(endpoint), stdio: "ignore" });
  const [code] = await once(run, "exit");
  return typeof code === "number" ? code : null;
};

const startServer = async (cwd: string): Promise<ChildProcess> => {
  const server = spawn(tsx, [serverScript], { cwd, env: emulatedAws(ENDPOINT) });
  const [chunk] = await once(server.stdout, "data");
  expect(String(chunk)).toBe("admin service at http://127.0.0.1:3000/\n");
  return server;
};

const changeEmail = (): Promise<Response> =>
  fetch("http://127.0.0.1:3000/customers/c-1/email", {
    method: "POST",
    headers: { "x-staff": "sam" },
    body: JSON.stringify({ email: "new@example.com" }),
  });

describe("the web app audit guide's preparation", () => {
  it("creates the buckets and the table, and is safe to run again", async () => {
    await Promise.all([removeBucket(LOG_BUCKET), removeBucket(EVIDENCE_BUCKET), removeTable()]);
    expect([await prepare(ENDPOINT), await prepare(ENDPOINT)]).toEqual([0, 0]);
  }, 60_000);

  it("stops when it can't tell whether a bucket exists, rather than trying to create it", async () => {
    const requests: string[] = [];
    const refusing = createServer((request, response) => {
      requests.push(`${request.method} ${request.url}`);
      response.writeHead(403).end();
    });
    refusing.listen(0, "127.0.0.1");
    await once(refusing, "listening");
    const address = refusing.address();
    try {
      if (address === null || typeof address === "string") throw new Error("no port");
      expect(await prepare(`http://127.0.0.1:${address.port}`)).not.toBe(0);
      expect(requests.map((request) => request.split(" ")[0])).toEqual(["HEAD"]);
    } finally {
      refusing.close();
    }
  }, 60_000);
});

describe("the web app audit guide's service", () => {
  it("records again once a failed start to the day's session clears", async () => {
    const folder = await mkdtemp(join(tmpdir(), "web-app-audit-"));
    const logKeys = generateNoteKey({ name: "audit.acme.example" });
    const appKeys = generateNoteKey({ name: "admin.acme.example" });
    if (!logKeys.ok || !appKeys.ok) throw new Error("could not generate keys");
    await Promise.all([
      writeFile(join(folder, "log.key"), logKeys.value.signerKey),
      writeFile(join(folder, "log.pub"), logKeys.value.verifierKey),
      writeFile(join(folder, "app.key"), appKeys.value.signerKey),
      removeBucket(LOG_BUCKET),
      removeBucket(EVIDENCE_BUCKET),
      removeTable(),
    ]);
    await s3.send(new CreateBucketCommand({ Bucket: LOG_BUCKET }));
    await createTessellogTable({ client: dynamo, table: TABLE });
    const server = await startServer(folder);
    try {
      expect((await changeEmail()).status).toBe(500);
      await s3.send(new CreateBucketCommand({ Bucket: EVIDENCE_BUCKET }));
      const retried = await changeEmail();
      expect({ status: retried.status, body: await retried.text() }).toEqual({
        status: 200,
        body: `${JSON.stringify({ session: `day-${new Date().toISOString().slice(0, 10)}`, sequence: 0 })}\n`,
      });
    } finally {
      server.kill("SIGTERM");
      await once(server, "exit");
      await rm(folder, { recursive: true, force: true });
    }
  }, 60_000);
});

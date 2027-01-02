import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CreateBucketCommand } from "@aws-sdk/client-s3";
import { createTessellogTable } from "@tessellog/driver-aws";
import { generateNoteKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { EVIDENCE_BUCKET, LOG_BUCKET, TABLE } from "../snippets/web-app-audit/aws.js";
import { ENDPOINT, flociDynamo, flociS3, removeBucket, removeTable } from "./fixtures/floci.js";
import { runSnippet } from "./fixtures/scripts.js";

const docs = fileURLToPath(new URL("..", import.meta.url));
const tsx = join(docs, "node_modules", ".bin", "tsx");
const serverScript = join(docs, "snippets", "web-app-audit", "server.ts");
const prepareScript = join(docs, "snippets", "web-app-audit", "prepare.ts");
const s3 = flociS3("us-east-1");
const dynamo = flociDynamo("us-east-1");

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

const changeEmail = (customer = "c-1", staff = "sam", email = "new@example.com"): Promise<Response> =>
  fetch(`http://127.0.0.1:3000/customers/${customer}/email`, {
    method: "POST",
    headers: { "x-staff": staff },
    body: JSON.stringify({ email }),
  });

const today = (): string => new Date().toISOString().slice(0, 10);

const tutorialKeys = async (folder: string, names: { readonly log: string; readonly app: string }): Promise<void> => {
  const logKeys = generateNoteKey({ name: names.log });
  const appKeys = generateNoteKey({ name: names.app });
  if (!logKeys.ok || !appKeys.ok) throw new Error("could not generate keys");
  await Promise.all([
    writeFile(join(folder, "log.key"), logKeys.value.signerKey),
    writeFile(join(folder, "log.pub"), logKeys.value.verifierKey),
    writeFile(join(folder, "app.key"), appKeys.value.signerKey),
    writeFile(join(folder, "app.pub"), appKeys.value.verifierKey),
  ]);
};

const freshStorage = async (): Promise<void> => {
  await Promise.all([removeBucket(s3, LOG_BUCKET), removeBucket(s3, EVIDENCE_BUCKET), removeTable(dynamo, TABLE)]);
  await Promise.all([s3.send(new CreateBucketCommand({ Bucket: LOG_BUCKET })), createTessellogTable({ client: dynamo, table: TABLE })]);
};

describe("the web app audit guide's preparation", () => {
  it("creates the buckets and the table, and is safe to run again", async () => {
    await Promise.all([removeBucket(s3, LOG_BUCKET), removeBucket(s3, EVIDENCE_BUCKET), removeTable(dynamo, TABLE)]);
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
    await Promise.all([tutorialKeys(folder, { log: "audit.acme.example", app: "admin.acme.example" }), freshStorage()]);
    await s3.send(new CreateBucketCommand({ Bucket: EVIDENCE_BUCKET }));
    const server = await startServer(folder);
    try {
      await removeBucket(s3, EVIDENCE_BUCKET);
      expect((await changeEmail()).status).toBe(500);
      await s3.send(new CreateBucketCommand({ Bucket: EVIDENCE_BUCKET }));
      const retried = await changeEmail();
      expect({ status: retried.status, body: await retried.text() }).toEqual({
        status: 200,
        body: `${JSON.stringify({ session: `day-${today()}`, sequence: 0 })}\n`,
      });
    } finally {
      server.kill("SIGTERM");
      await once(server, "exit");
      await rm(folder, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("the web app audit guide's audit", () => {
  it("verifies a day's exported evidence, warning that the open session may still grow", async () => {
    const folder = await mkdtemp(join(tmpdir(), "web-app-audit-"));
    await Promise.all([tutorialKeys(folder, { log: "audit.acme.example/admin", app: "acme-admin" }), freshStorage()]);
    await s3.send(new CreateBucketCommand({ Bucket: EVIDENCE_BUCKET }));
    const server = await startServer(folder);
    try {
      expect((await changeEmail("c-1042", "alice", "new@example.com")).status).toBe(200);
      expect((await changeEmail("c-2001", "bob", "other@example.com")).status).toBe(200);
      const exported = await fetch(`http://127.0.0.1:3000/audit/${today()}`);
      await writeFile(join(folder, "day.evidence.json"), await exported.text());
      expect(await runSnippet("web-app-audit/audit.ts", { cwd: folder, args: ["day.evidence.json"] })).toEqual({
        code: 0,
        stdout: `verified: 2 events of session day-${today()} by acme-admin are in audit.acme.example/admin and match their records, but the session has no closing event, so later events may have been left out\n`,
        stderr: "",
      });
    } finally {
      server.kill("SIGTERM");
      await once(server, "exit");
      await rm(folder, { recursive: true, force: true });
    }
  }, 60_000);
});

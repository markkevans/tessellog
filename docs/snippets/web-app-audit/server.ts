import { readFile } from "node:fs/promises";
import { createAppender } from "@tessellog/appender";
import { createAuditRecorder, createObjectEvidenceStore, type SessionRecorder } from "@tessellog/audit-trail";
import { exportSession } from "@tessellog/audit-trail/experimental";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { signerFromKey, verifierFromKey } from "@tessellog/core";
import { createS3ObjectStore, openAwsDriver } from "@tessellog/driver-aws";
import { serveNode } from "@tessellog/http/node";
import { dynamo, EVIDENCE_BUCKET, LOG_BUCKET, s3, TABLE } from "./aws.js";

const driver = await openAwsDriver({ s3, bucket: LOG_BUCKET, dynamo, table: TABLE });
const appender = createAppender({ driver, signer: signerFromKey(await readFile("log.key", "utf8")), checkpointInterval: 1000 });
const store = await createObjectEvidenceStore({
  objects: createS3ObjectStore({ client: s3, bucket: EVIDENCE_BUCKET }),
  prefix: "sessions/",
});
const recorder = createAuditRecorder({ appender, store, signer: signerFromKey(await readFile("app.key", "utf8")) });
const proofs = createTlogProofMaker({ fetcher: appender.reader, logVerifier: verifierFromKey(await readFile("log.pub", "utf8")) });

let sessions: ReadonlyMap<string, Promise<SessionRecorder>> = new Map();
const sessionFor = (day: string): Promise<SessionRecorder> => {
  const existing = sessions.get(day);
  if (existing !== undefined) {
    return existing;
  }
  const resumed = recorder.resumeSession(`day-${day}`);
  sessions = new Map([...sessions, [day, resumed]]);
  resumed.catch(() => {
    sessions = new Map([...sessions].filter(([, session]) => session !== resumed));
  });
  return resumed;
};

const json = (status: number, body: unknown): Response =>
  new Response(`${JSON.stringify(body)}\n`, { status, headers: { "content-type": "application/json" } });

const changeEmail = async (customer: string, request: Request): Promise<Response> => {
  const staff = request.headers.get("x-staff");
  const body: unknown = await request.json();
  if (staff === null || typeof body !== "object" || body === null || !("email" in body) || typeof body.email !== "string") {
    return json(400, { error: "send an x-staff header and a JSON body with an email" });
  }
  const today = new Date().toISOString().slice(0, 10);
  const session = await sessionFor(today);
  const recorded = await session.record("email_changed", { customer, email: body.email, staff });
  await appender.awaitPublication(recorded.index);
  return json(200, { session: `day-${today}`, sequence: recorded.sequence });
};

const exportDay = async (day: string): Promise<Response> => {
  const evidence = await exportSession({ store, proofs, session: `day-${day}` });
  return evidence.ok
    ? new Response(evidence.value, { headers: { "content-type": "application/json" } })
    : json(404, { error: evidence.error });
};

const handler = async (request: Request): Promise<Response> => {
  const { pathname } = new URL(request.url);
  const email = /^\/customers\/([A-Za-z0-9-]+)\/email$/.exec(pathname);
  if (request.method === "POST" && email?.[1] !== undefined) {
    return changeEmail(email[1], request);
  }
  const audit = /^\/audit\/(\d{4}-\d{2}-\d{2})$/.exec(pathname);
  if (request.method === "GET" && audit?.[1] !== undefined) {
    return exportDay(audit[1]);
  }
  return json(404, { error: "not found" });
};

const server = await serveNode({ handler, port: 3000, host: "127.0.0.1", onError: console.error });
console.log(`admin service at ${server.url}`);

const shutdown = async (): Promise<void> => {
  await server.close();
  await appender.shutdown();
  await driver.close();
};
let stopping: Promise<void> | undefined;
const stop = (): Promise<void> => (stopping ??= shutdown());
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());

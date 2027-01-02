# Tutorial: an audit log for a web app on AWS

Most applications keep an audit log of who changed what, and when. It's usually a table in the application's own database, so anyone with enough access, including an attacker, can edit or delete entries without leaving a trace. An auditor has to take it on trust.

In this tutorial you'll build an audit log that can't be quietly changed. It's for a small admin service where staff update customers' email addresses. It runs on AWS, using S3 for file storage and DynamoDB as the database. When you finish:
- the service signs a record of every change, including who made it;
- the details, which include personal data, stay in a private S3 bucket, and the public log holds only a fingerprint of each change;
- an auditor can check that no change was edited, added or removed afterwards, without any access to your systems;
- the service can restart or redeploy and carry on the same day's record.

You'll build and test everything on your own computer first, using an AWS emulator, and then deploy to AWS. It takes about thirty minutes. It uses the same building blocks as the [AI agent audit trail tutorial](./agent-audit.md). Its "How it works" section explains the idea in brief.

## What this does and doesn't prove

The service holds a key and signs each change it records. So the audit shows that **the service** recorded these changes, in this order. It also shows that nothing was altered or removed afterwards, even by someone who later gains full control of your servers. The changes go into a [transparency log](./transparency-logs.md), so that history is public.

There are limits. Without witnesses, the log could show the auditor a different history from everyone else. [Going further](#going-further) shows how to add them. The audit also can't show that the service recorded every change truthfully when it happened. A compromised service could have skipped one. Nor can the audit show that you haven't held back a whole day's session, since it only checks the evidence it is given. To guard against that, the people making changes would sign them with their own keys. In this tutorial the member of staff is named in each record but doesn't sign it.

## Set up a project

You need Node.js 24 or later. You also need [Docker](https://docs.docker.com/get-docker/) to run the emulator, a program that imitates AWS on your computer.

```sh
mkdir audit-service && cd audit-service
npm init -y
npm pkg set type=module
npm install @tessellog/core @tessellog/appender @tessellog/client @tessellog/http @tessellog/driver-aws @tessellog/audit-trail @aws-sdk/client-s3 @aws-sdk/client-dynamodb
npm install --save-dev tsx @tessellog/cli
```

## 1. Keys

```sh
npx tessellog keygen --name audit.acme.example/admin --out log
npx tessellog keygen --name acme-admin --out app
```

`log.key` signs the log's **checkpoints**. A checkpoint is a short signed statement of the log's size and contents. `app.key` is the service's own key, and it signs each change the service records. Give the auditor the two public keys, `log.pub` and `app.pub`.

## 2. AWS on your computer

[Floci](https://hub.docker.com/r/floci/floci) emulates S3 and DynamoDB on your computer. You can try everything without an AWS account.

```sh
docker run -d -p 4566:4566 floci/floci:2.4.0
export AWS_ENDPOINT_URL=http://127.0.0.1:4566 AWS_REGION=us-east-1 AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test
unset AWS_PROFILE
```

`AWS_ENDPOINT_URL` sends every AWS request to the emulator. The other settings are test credentials. Credentials are the keys that let a program use an AWS account. If you normally use AWS, don't skip `unset AWS_PROFILE`. A profile takes priority over the test credentials, and the code would try to sign in to your real account. Run the scripts and the server in this terminal, because they need these settings. The `curl` commands can run in any terminal.

## 3. Buckets and a table

The service uses two S3 buckets and a DynamoDB table:
- `acme-audit-log` is the bucket for the log. You can publish its public files for anyone to check, but its `.state/` folder must stay private.
- `acme-audit-evidence` is a private bucket for the records themselves.
- `acme-audit-log` is also the name of the table. It hands out positions in the log, and makes sure only one copy of the service writes to it at a time ([Choosing a storage driver](./drivers.md#aws-s3-and-dynamodb)).

Save the shared settings as `aws.ts`:

<!-- snippet: web-app-audit/aws.ts -->
```ts
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";

export const LOG_BUCKET = "acme-audit-log";
export const EVIDENCE_BUCKET = "acme-audit-evidence";
export const TABLE = "acme-audit-log";

const emulated = process.env["AWS_ENDPOINT_URL"] !== undefined;

export const s3 = new S3Client({ forcePathStyle: emulated });
export const dynamo = new DynamoDBClient({});
```

Then save this as `prepare.ts` and run `npx tsx prepare.ts`. It's safe to run more than once.

<!-- snippet: web-app-audit/prepare.ts -->
```ts
import { CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { createTessellogTable } from "@tessellog/driver-aws";
import { dynamo, EVIDENCE_BUCKET, LOG_BUCKET, s3, TABLE } from "./aws.js";

const createBucket = async (bucket: string): Promise<void> => {
  const exists = await s3.send(new HeadBucketCommand({ Bucket: bucket })).then(
    () => true,
    (error: unknown) => {
      if (error instanceof Error && error.name === "NotFound") {
        return false;
      }
      throw error;
    },
  );
  if (!exists) {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
};

await createBucket(LOG_BUCKET);
await createBucket(EVIDENCE_BUCKET);
await createTessellogTable({ client: dynamo, table: TABLE });
console.log(`ready: buckets ${LOG_BUCKET} and ${EVIDENCE_BUCKET}, table ${TABLE}`);
```

## 4. The service

Save this as `server.ts`. It's a small web service with two routes:
- `POST /customers/<id>/email` changes a customer's email address, and records the change;
- `GET /audit/<day>` exports that day's evidence for an auditor.

<!-- snippet: web-app-audit/server.ts -->
```ts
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
```

Each day's changes form one **session**, such as `day-2026-12-23`. A session is a numbered sequence of events, so an auditor can check that none is missing. `resumeSession` carries on from the last number stored. A restart or a deploy doesn't break the sequence. If resuming fails, for example because S3 is briefly unavailable, the service forgets that attempt, so the next request tries again.

The service records each change before it replies. `record` seals the change, adds its fingerprint to the log and saves the record to the evidence bucket. `awaitPublication` then waits until the change is in a signed checkpoint, which takes about a second. When the reply arrives, the change is on the record. In your own service, update your database in the same handler.

The member of staff is a stand-in. Anyone could send an `x-staff` header. In a real service, take the person from your sign-in system, and protect `/audit/` so only auditors can reach it ([Who may add records](./personalities.md#who-may-add-records)).

Start the service with `npx tsx server.ts`. In a second terminal, make two changes:

```sh
curl -X POST -H 'x-staff: alice' --data '{"email":"new@example.com"}' http://127.0.0.1:3000/customers/c-1042/email
curl -X POST -H 'x-staff: bob' --data '{"email":"other@example.com"}' http://127.0.0.1:3000/customers/c-2001/email
```

```text
{"session":"day-2026-12-23","sequence":0}
{"session":"day-2026-12-23","sequence":1}
```

## 5. Audit a day

Export the day's evidence:

```sh
curl -s http://127.0.0.1:3000/audit/$(date -u +%F) > day.evidence.json
```

The auditor needs only the evidence and the two public keys. Save this as `audit.ts` and run `npx tsx audit.ts day.evidence.json`:

<!-- snippet: web-app-audit/audit.ts -->
```ts
import { readFile } from "node:fs/promises";
import { auditEvidence } from "@tessellog/audit-trail/experimental";
import { verifierFromKey } from "@tessellog/core";

const file = process.argv[2] ?? "";
const report = await auditEvidence({
  evidence: await readFile(file, "utf8"),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
  actorVerifiers: [verifierFromKey(await readFile("app.pub", "utf8"))],
});

console.log(report.message);
report.problems.slice(1).forEach((problem) => console.log(`  also: ${problem}`));
process.exitCode = { verified: 0, failed: 1, incomplete: 2 }[report.verdict];
```

```text
verified: 2 events of session day-2026-12-23 by acme-admin are in audit.acme.example/admin and match their records, but the session has no closing event, so later events may have been left out
```

You can make the same check without the script, using `npx tessellog audit day.evidence.json --log-key log.pub --actor-key app.pub` ([The tessellog command](./cli.md#auditing-evidence)).

A day's session has no natural end, which is what the end of that verdict warns about. Evidence exported during the day stops at the latest change. Evidence with its last changes cut off would read the same. To prove a day's record is whole, call `close()` on the day's session once the day is over, from a scheduled job, say. It records a closing event that counts the day's changes. Then audit with `requireClosed: true`, or `--require-closed` on the command line, so evidence without its closing event fails.

Now edit a record in the file, or remove one, and run the audit again. It fails, and says which change was altered or which number is missing. The "Try to cheat" step of the [agent tutorial](./agent-audit.md) shows both.

> **Experimental.** The evidence carries offline proofs that follow a draft standard, [tlog-proof](https://c2sp.org/tlog-proof). Its format may change in a minor release.

## 6. Restart and carry on

Stop the service with Ctrl-C, start it again, and make another change:

```sh
curl -X POST -H 'x-staff: alice' --data '{"email":"third@example.com"}' http://127.0.0.1:3000/customers/c-3003/email
```

```text
{"session":"day-2026-12-23","sequence":2}
```

Export and audit again, and you'll see `verified: 3 events of session day-2026-12-23 …`. The day's record carried on across the restart.

## 7. What is where

The `acme-audit-evidence` bucket holds the records, with customer numbers, email addresses and staff names. Treat it like your database. It must never be public.

The `acme-audit-log` bucket holds the log. Its `checkpoint` and `tile/` files contain only signatures and fingerprints. No email address appears anywhere in them. You can publish them, so that anyone can [monitor](./verifying.md#monitoring) that the log only ever grows. Its `.state/` folder is private working data, and must never be public ([Choosing a storage driver](./drivers.md)).

## 8. Deploy to AWS

The same code runs on AWS. Only the setup around it changes:
1. Create the buckets and the table. Run `prepare.ts` once with real AWS credentials, or use your infrastructure tool. `createTessellogTable` makes a table of the right shape, and it's safe to run on every start.
2. Give the service its permissions. It needs to read and write both buckets, and to use the table. [Choosing a storage driver](./drivers.md#aws-s3-and-dynamodb) has the exact list. The evidence bucket also needs `s3:ListBucket`, because the evidence store lists a session's records to read or forget them.
3. Keep the keys secret. Load `log.key` and `app.key` from AWS Secrets Manager rather than from files. Never put them in your code or image ([Keeping the signer key safe](./keys-and-signing.md#keeping-the-signer-key-safe)).
4. Run exactly one copy. Only one program can write to a log at a time. A second copy is refused with `log is held by another writer` until the first stops ([One writer at a time](./drivers.md#one-writer-at-a-time)). Run the service as a single task, such as one ECS task, and let a replacement take over when you redeploy. If a copy crashes, its successor can write once the old copy's lease runs out, after about a minute.
5. Serve it over HTTPS, behind a load balancer, with your real sign-in in front.
6. If you like, publish the log. Allow public reads of `checkpoint` and `tile/` in `acme-audit-log`, for example through CloudFront, and nothing else.

Then point the [`tessellog monitor`](./cli.md#checking-a-log) command at the published log. It tells you if anything goes wrong ([Operating a log](./operations.md)).

## 9. Forgetting

Data-protection rules may require you to delete a customer's records. `store.forget(session)` deletes a whole session's records from the evidence bucket. The log keeps only fingerprints, and they reveal nothing without the records. So the log itself never needs changing.

With one session per day, forgetting removes everyone's changes for that day. You may need to forget one customer's records on their own. In that case, give each customer a session of their own, such as `customer-c-1042`. Then `forget` removes exactly that customer's history, and you can still audit every other session.

## Going further

Add independent **witnesses**. A witness countersigns the log's checkpoints, so the log can't show the auditor a different history from everyone else ([Witnessing](./witnessing.md)). The agent tutorial shows the setup.

Have people sign their own changes. Give each member of staff a key and record their changes with it. The audit then shows who signed each change, as well as that the service recorded it.

Run it on Cloudflare. The same building blocks work there, with R2 for the buckets and D1 for the table ([Choosing a storage driver](./drivers.md#cloudflare-r2-and-d1)). `createR2ObjectStore` from `@tessellog/driver-cloudflare` provides the storage for the evidence store.

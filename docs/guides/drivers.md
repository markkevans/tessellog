# Choosing a storage driver

A **driver** decides where your log is stored. Every driver keeps two kinds of data:
- **Public files** that anyone may read. These are the checkpoint, the tiles and the entry bundles ([part 5](./tiles.md)).
- **Private state** that only the log's writer uses. It must never be public. It holds:
  - *sequenced batches*, which are entries that have an index but haven't been added to the tree yet;
  - the *tree state*, which is the tree's current size and root;
  - for cloud drivers, a *lease*, which makes sure only one writer is active.

You can rebuild the public files from the entries. Nothing can rebuild the private state, so back it up and keep it private.

| Driver | Package | Public files | Private state | Good for |
|---|---|---|---|---|
| Memory | `@tessellog/appender` (`createMemoryDriver`) | in memory | in memory | tests, demos |
| POSIX | `@tessellog/driver-posix` | a directory | `.state/` in that directory | one machine; serve with any web server |
| AWS | `@tessellog/driver-aws` | S3 | `.state/` in the S3 bucket, plus a DynamoDB table | production on AWS, reads from S3 or CloudFront |
| Cloudflare | `@tessellog/driver-cloudflare` | R2 | `.state/` in the R2 bucket, plus a D1 database | Workers and Durable Objects |
| Your own | `@tessellog/driver-object-store` | any object store | `.state/` in the object store, plus your coordinator | other clouds and databases |

All of these drivers pass the same [conformance suite](#testing-a-driver), and you can run it against your own.

## One writer at a time

A log has exactly one writer. Two appenders could both hand out positions safely, but only one program at a time may build the log's tree, a step called [integration](./life-of-an-entry.md). Each driver enforces this:
- POSIX keeps entries waiting to be added to the tree in `.state/sequenced/`, one file per batch, each with its entry count and a SHA-256 of its entries. It also records the next index in `.state/next`, so a lost batch file can never make an index be handed out twice. Hidden files, such as macOS's `.DS_Store`, are ignored there; any other unexpected file stops the driver opening.
- POSIX uses a lock file, `.state/lock`, which records the process and computer holding it. A second `openPosixDriver` on the same directory fails, naming that process, until the first one calls `close()`. If the process that held the lock is no longer running on this computer, the next writer takes the lock over by itself. That includes a restarted container whose writer has the same process ID as the one that crashed. A lock left by another computer is never taken over, because its process can't be checked from here.
- AWS and Cloudflare use a lease row, which the writer renews every third of its duration for as long as it is open. It lasts 60 seconds by default, set by `leaseDuration`. If a renewal finds that another writer holds the lease, every write fails from then on with `lost the single-writer lease`, so restart the writer. A renewal that fails for another reason, such as a throttled request, is reported to `onError` and tried again; writes stop only if no renewal succeeds for a whole lease duration. A second writer fails with `log is held by another writer` until `close()` releases the lease or it expires. A crashed writer's lease runs out.

The lease is there so a mistake fails straight away, with a clear message. The log's safety doesn't depend on it. Every update first checks that nothing else has changed the data, using a [compare-and-swap](./glossary.md), so two writers can never corrupt the log.

## POSIX

<!-- snippet: quickstart/posix-log.ts -->
```ts
import { readFile } from "node:fs/promises";
import { createAppender } from "@tessellog/appender";
import { signerFromKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const driver = await openPosixDriver({ root: "./my-log" });
const appender = createAppender({ driver, signer: signerFromKey(await readFile("my-log.key", "utf8")) });

const added = await Promise.all(
  ["first", "second", "third"].map((text) => appender.add(new TextEncoder().encode(text))),
);
console.log(added.map(({ index }) => index));

await appender.shutdown();
await driver.close();
```

Each file is written to a temporary file, flushed to disk, then renamed into place. A file is either written in full or not at all, so a crash never leaves a half-written one.

You can serve the directory with nginx, Caddy or a CDN. Don't serve `.state/`. You can also use `tessellog serve`, which serves the log through `@tessellog/http` and never serves `.state/`.

The same package provides `openPosixAntispamStore` and `openPosixWitnessStore`.

## AWS: S3 and DynamoDB

<!-- snippet: drivers/aws.ts -->
```ts
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { createAppender } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { createTessellogTable, openAwsDriver } from "@tessellog/driver-aws";

export const openLogOnAws = async (signer: NoteSigner) => {
  const dynamo = new DynamoDBClient({ region: "eu-west-2" });
  await createTessellogTable({ client: dynamo, table: "my-log" });

  const driver = await openAwsDriver({
    s3: new S3Client({ region: "eu-west-2" }),
    bucket: "my-log-tiles",
    dynamo,
    table: "my-log",
  });
  return { driver, appender: createAppender({ driver, signer }) };
};
```

`createTessellogTable` creates the one DynamoDB table the driver needs. It has a string `pk`, a numeric `sk` and on-demand billing. If the table already exists, it does nothing, so you can call it every time the log starts. You can also create the table in your infrastructure code instead.

Sequencing is a single `TransactWriteItems` call, which advances the counter and records the batch together. A crash can leave an unused batch object in S3, but never a gap in the indices. If the transaction loses a race with another writer, or DynamoDB throttles it, the coordinator tries again up to eight times, waiting longer each time, then fails with a clear error (`reserveAttempts` and `reserveBackoffMs` on `createDynamoCoordinator`).

For reads, point clients at the bucket, or at CloudFront in front of it. Make `checkpoint` and `tile/` public and keep `.state/` private. In the [`aws-log`](../../examples/aws-log) example the service only takes writes, and its clients verify straight from S3.

For [antispam](./antispam.md), `createDynamoAntispamStore({ client, table })` remembers the records already logged. It uses the same table.

The writer's AWS identity needs these IAM permissions: `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on the bucket, plus `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `Query` and `TransactWriteItems` on the table.

## Cloudflare: R2 and D1

<!-- snippet: drivers/cloudflare.ts -->
```ts
import { createAppender } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { openCloudflareDriver, type D1DatabaseLike, type R2BucketLike } from "@tessellog/driver-cloudflare";

type Env = { readonly LOG_BUCKET: R2BucketLike; readonly LOG_DB: D1DatabaseLike };

export const openLogOnCloudflare = async (env: Env, signer: NoteSigner) => {
  const driver = await openCloudflareDriver({ bucket: env.LOG_BUCKET, db: env.LOG_DB, leaseDuration: 15_000 });
  return { driver, appender: createAppender({ driver, signer }) };
};
```

Run the appender in a **Durable Object**, rather than a stateless Worker. A Durable Object makes a natural single writer, and it stays alive while requests wait for publication. In the [`cloudflare-worker`](../../examples/cloudflare-worker) example, a Worker routes every request to one Durable Object, which serves the log through `@tessellog/http`. The example runs in Node and, bundled, on workerd.

Cloudflare can stop a Durable Object at any time without warning and start a fresh one. A shorter `leaseDuration`, such as 15 seconds, lets the fresh instance take over sooner.

The bindings are typed by their shape, as `R2BucketLike` and `D1DatabaseLike`. The driver needs neither `nodejs_compat` nor `@cloudflare/workers-types`.

D1 integers cross the boundary as decimal text, so indices are exact up to 2^63 − 1.

## Writing your own driver

Most cloud stores are an object store plus something that can do a conditional write. `@tessellog/driver-object-store` turns those into a full driver:

<!-- snippet: drivers/object-store.ts -->
```ts
import { createLeasedDriver, type Coordinator, type Lease, type ObjectStore } from "@tessellog/driver-object-store";

type Bucket = {
  readonly read: (key: string) => Promise<Uint8Array | undefined>;
  readonly write: (key: string, value: Uint8Array) => Promise<void>;
  readonly writeIfAbsent: (key: string, value: Uint8Array) => Promise<boolean>;
  readonly writeIfUnchanged: (key: string, value: Uint8Array, expected: Uint8Array | undefined) => Promise<boolean>;
  readonly remove: (keys: readonly string[]) => Promise<void>;
  readonly keysStartingWith: (prefix: string) => Promise<readonly string[]>;
};

export const bucketStore = (bucket: Bucket): ObjectStore => ({
  get: (key) => bucket.read(key),
  put: (key, value) => bucket.write(key, value),
  create: (key, value) => bucket.writeIfAbsent(key, value),
  replace: (key, value, expected) => bucket.writeIfUnchanged(key, value, expected),
  delete: (key) => bucket.remove([key]),
  deleteMany: (keys) => bucket.remove(keys),
  list: (prefix) => bucket.keysStartingWith(prefix),
});

export const openDriver = (bucket: Bucket, coordinator: Coordinator, lease: Lease) =>
  createLeasedDriver({ objects: bucketStore(bucket), coordinator, lease, leaseDuration: 60_000 });
```

The object store's `replace(key, data, expected)` must write only if the object still holds `expected` (or doesn't exist, when `expected` is `undefined`), and return whether it did. On S3 that's a put with `If-Match` or `If-None-Match: *`; on R2, `onlyIf`. The checkpoint is written this way, so a slow writer can never put an older checkpoint back over a newer one. `create(key, data)` must write only if nothing is stored under `key`, and return whether it did: `If-None-Match: *` on S3, `onlyIf: { etagDoesNotMatch: "*" }` on R2. Tiles and entry bundles are written this way. If one is already there with the same content, as after a crash, the driver carries on. If its content differs, the driver refuses to write.

`list(prefix)` must return every key that starts with `prefix`, in order, as S3's and R2's listings do.

The `Coordinator` is the hard part. It must:
- Give each `sequence(entries)` a contiguous range of indices, atomically and durably. An empty batch reserves nothing and returns the next index.
- Return the stored batches that hold entries at or after a given index, in order, each with the index of its first entry. Report what is stored: the appender refuses to integrate if the batches don't run on from the tree without a gap.
- Advance the tree state only from the size the integration was computed from (`fromSize` in the update), as a compare-and-swap, and refuse the update if the tree has moved on.
- Forget batches that lie wholly below a size.

The same package has the pieces around it. `createObjectStoreDriver({ objects, coordinator })` builds the driver without a lease, for when something else already makes sure only one writer runs. `createMemoryObjectStore()` and `createMemoryCoordinator()` stand in for real storage in tests. A coordinator that keeps each batch's entries in the object store and only its reservation in a table, as the DynamoDB and D1 coordinators do, can use `storeBatchPayload` and `readStoredBatch`: the second refuses a batch that has gone missing or doesn't match its reservation. The [README](../../packages/driver-object-store/README.md) gives their options.

For anything else, implement `LogDriver` directly. It and everything else a driver implements or throws come from `@tessellog/appender/driver`. It has nine methods: `sequence`, `readSequenced`, `readTreeState`, `readTile`, `readEntryBundle`, `writeIntegration`, `readCheckpoint`, `writeCheckpoint` and `collectGarbage`. `writeCheckpoint(checkpoint, replaces)` must refuse if the stored checkpoint isn't `replaces`. Refuse with the appender's own errors: `TreeStateChangedError` when the tree has moved on from `fromSize`, and `CheckpointChangedError` when the checkpoint isn't `replaces`. The conformance tests check for both. [ADR 5](../adr/0005-log-driver-contract.md) explains the contract.

## Testing a driver

`@tessellog/driver-conformance` holds the test suites that the built-in drivers pass. Run them against your driver in Vitest:

<!-- snippet: drivers/conformance.ts -->
```ts
import { createMemoryDriver } from "@tessellog/appender";
import { describeLogDriver } from "@tessellog/driver-conformance";

describeLogDriver("my driver", async () => {
  const driver = createMemoryDriver();
  return { driver, cleanup: async () => undefined };
});
```

There are also `describeObjectStore`, `describeCoordinator`, `describeAntispamStore` and `describeWitnessStore`. Give each test a fresh, empty store, and release it in `cleanup`.

A driver whose storage outlives the process has more to prove. `describeLogDriverRestarts` checks that reopening carries on where the last writer stopped, and that a second writer is refused while one is open. `describeExpiringLease` checks that a new writer takes over once a lease runs out, and that the stale writer then fails. `describeSharedCoordinator` and `describeSharedAntispamStore` check a coordinator or store through two instances over the same storage, and `describePayloadCoordinator` checks that a coordinator keeping its batches in an object store refuses one that has gone missing or been changed. These take your backend's own error messages, and a way to open a second instance. The [driver-conformance README](../../packages/driver-conformance/README.md) lists every suite.

The suites check each call. To check what survives a failure, wrap your driver in `faultyDriver(driver, faults)`, which makes a chosen call fail once (`"fail"`) or fail from then on as if the process had died (`"crash"`). Then reopen the storage and pass what you saw to `checkLogInvariants`, which checks the three things a log must never get wrong: every acknowledged entry verifies at its index, each published checkpoint is consistent with the one before, and the published size never goes down. It returns the problems it finds, or none. The POSIX driver's model test runs seeded random sequences of crashes, restarts and tampering this way.

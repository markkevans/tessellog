# @tessellog/driver-object-store

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/driver-object-store/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Builds a tessellog storage driver (a `LogDriver`) for storage tessellog doesn't support yet, from three parts:
- an `ObjectStore`: file storage that keeps data by name, such as S3 or R2 (get, put, delete, deleteMany);
- a `Coordinator`: a small database that hands out positions with no gaps or overlaps, and updates the tree's size only if nobody else changed it first;
- optionally, a `Lease`: a time-limited claim that only one program may write to the log.

The AWS and Cloudflare drivers are built this way, and drivers for other clouds and databases can be too. Test yours with [`@tessellog/driver-conformance`](https://www.npmjs.com/package/@tessellog/driver-conformance).

```sh
npm install @tessellog/driver-object-store @tessellog/appender
```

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

## API

- `createObjectStoreDriver({ objects, coordinator, entriesPath?, keepPartialTiles? })` and `createLeasedDriver({ objects, coordinator, lease, leaseDuration, clock?, onError?, entriesPath?, keepPartialTiles? })`. The leased driver renews `lease` every third of `leaseDuration`. A lease that throws `LeaseLostError` from `renew` is lost, and every write then rejects with `lost the single-writer lease`; other renewal failures go to `onError` and are retried, and writes stop only once no renewal has succeeded for `leaseDuration`. `keepPartialTiles: true` stops garbage collection deleting partial tiles, for storage that locks them; it still clears integrated entries from the sequencing state and moves on. Turning it off later doesn't go back for the partial tiles it skipped.
- The contracts: `ObjectStore`, `Coordinator` and `Lease`.
- `createMemoryObjectStore` and `createMemoryCoordinator`, for tests.
- `storeBatchPayload(payloads, entries)` and `readStoredBatch(payloads, { firstIndex, key, count, hash })`, for a coordinator that keeps batch payloads in an object store and its reservations in a table. The first writes the payload under `.state/sequenced/` and returns its key and SHA-256 as hex; the second reads it back and refuses a payload that has gone, a recorded hash that isn't hex, or a payload whose entry count or hash doesn't match the reservation. Both use the appender's `encodeBatchPayload` and `decodeBatchPayload`, which the POSIX driver shares.

Check your parts with `describeObjectStore` and `describeCoordinator` from `@tessellog/driver-conformance`.

Guide: [choosing a storage driver](https://github.com/markkevans/tessellog/blob/main/docs/guides/drivers.md#writing-your-own-driver).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.

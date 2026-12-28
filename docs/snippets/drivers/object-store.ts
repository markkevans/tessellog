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

import type { ObjectStore } from "@tessellog/driver-object-store";
import { sameContent } from "@tessellog/appender/internal";
import type { R2BucketLike } from "./bindings.js";

const DELETE_BATCH = 1000;

const listFrom = async (bucket: R2BucketLike, prefix: string, cursor: string | undefined): Promise<readonly string[]> => {
  const listing = await bucket.list(cursor === undefined ? { prefix } : { prefix, cursor });
  const keys = listing.objects.map(({ key }) => key);
  return listing.truncated ? [...keys, ...(await listFrom(bucket, prefix, listing.cursor))] : keys;
};

export const createR2ObjectStore = ({ bucket }: { readonly bucket: R2BucketLike }): ObjectStore => ({
  get: async (key) => {
    const object = await bucket.get(key);
    return object === null ? undefined : new Uint8Array(await object.arrayBuffer());
  },
  put: async (key, data) => {
    await bucket.put(key, data);
  },
  create: async (key, data) => (await bucket.put(key, data, { onlyIf: { etagDoesNotMatch: "*" } })) !== null,
  replace: async (key, data, expected) => {
    const current = await bucket.get(key);
    const stored = current === null ? undefined : new Uint8Array(await current.arrayBuffer());
    if (!sameContent(stored, expected)) {
      return false;
    }
    const onlyIf = current === null ? { etagDoesNotMatch: "*" } : { etagMatches: current.etag };
    return (await bucket.put(key, data, { onlyIf })) !== null;
  },
  delete: async (key) => {
    await bucket.delete(key);
  },
  deleteMany: async (keys) => {
    await Promise.all(
      Array.from({ length: Math.ceil(keys.length / DELETE_BATCH) }, (_, i) =>
        bucket.delete(keys.slice(i * DELETE_BATCH, (i + 1) * DELETE_BATCH)),
      ),
    );
  },
  list: (prefix) => listFrom(bucket, prefix, undefined),
});

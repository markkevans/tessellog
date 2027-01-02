import type { BundleAddress } from "@tessellog/core";
import { createLeasedDriver, DEFAULT_LEASE_DURATION_MS, type LeasedDriver } from "@tessellog/driver-object-store";
import { requireLogFormat } from "@tessellog/driver-object-store/internal";
import type { D1DatabaseLike, R2BucketLike } from "./bindings.js";
import { createD1Coordinator } from "./d1-coordinator.js";
import { acquireD1Lease } from "./d1-lease.js";
import { createR2ObjectStore } from "./r2-object-store.js";

export type CloudflareDriverOptions = {
  readonly bucket: R2BucketLike;
  readonly db: D1DatabaseLike;
  readonly leaseDuration?: number;
  readonly clock?: () => number;
  readonly entriesPath?: (address: BundleAddress) => string;
  readonly keepPartialTiles?: boolean;
  readonly onError?: (error: unknown) => void;
};

export type CloudflareDriver = LeasedDriver;

export const openCloudflareDriver = async ({
  bucket,
  db,
  leaseDuration = DEFAULT_LEASE_DURATION_MS,
  clock = Date.now,
  entriesPath,
  keepPartialTiles,
  onError,
}: CloudflareDriverOptions): Promise<CloudflareDriver> => {
  const objects = createR2ObjectStore({ bucket });
  const coordinator = await createD1Coordinator({ db, payloads: objects });
  const lease = await acquireD1Lease({ db, duration: leaseDuration, clock });
  await requireLogFormat(objects, "the R2 bucket").catch(async (error: unknown) => {
    await lease.release();
    throw error;
  });
  return createLeasedDriver({ objects, coordinator, lease, leaseDuration, clock, onError, entriesPath, keepPartialTiles });
};

import {
  describeAntispamStore,
  describeExpiringLease,
  describeLogDriver,
  describeLogDriverRestarts,
  describeSharedAntispamStore,
} from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createD1AntispamStore, createR2ObjectStore, openCloudflareDriver } from "../src/index.js";
import { freshCloudflare, withCloudflare } from "./fixtures/miniflare.js";

describeLogDriver("the Cloudflare driver on Miniflare", async () => {
  const { bucket, db, dispose } = await freshCloudflare();
  const driver = await openCloudflareDriver({ bucket, db });
  return {
    driver,
    cleanup: async () => {
      try {
        await driver.close();
      } finally {
        await dispose();
      }
    },
  };
});

describeLogDriverRestarts("the Cloudflare driver on Miniflare", async () => {
  const { bucket, db, dispose } = await freshCloudflare();
  return {
    open: () => openCloudflareDriver({ bucket, db }),
    secondWriterError: "log is held by another writer",
    cleanup: dispose,
  };
});

describeExpiringLease("the Cloudflare driver on Miniflare", async () => {
  const { bucket, db, dispose } = await freshCloudflare();
  return {
    open: (timing) => openCloudflareDriver({ bucket, db, ...timing }),
    lostLeaseError: "lost the single-writer lease",
    cleanup: dispose,
  };
});

describeAntispamStore("the D1 antispam store on Miniflare", async () => {
  const { db, dispose } = await freshCloudflare();
  return { store: await createD1AntispamStore({ db }), cleanup: dispose };
});

describeSharedAntispamStore("the D1 antispam store on Miniflare", async () => {
  const { db, dispose } = await freshCloudflare();
  return { subject: await createD1AntispamStore({ db }), another: () => createD1AntispamStore({ db }), cleanup: dispose };
});

describe("keeping partial tiles under an R2 bucket lock", () => {
  it("leaves partial tiles in place when collecting garbage, if asked to", () =>
    withCloudflare(async ({ bucket, db }) => {
      const objects = createR2ObjectStore({ bucket });
      await objects.put("tile/0/000.p/1", new Uint8Array(32));
      const driver = await openCloudflareDriver({ bucket, db, keepPartialTiles: true });
      try {
        await driver.sequence(Array.from({ length: 256 }, (_, i) => new TextEncoder().encode(`e${i}`)));
        await driver.collectGarbage(256n);
        expect([await objects.get("tile/0/000.p/1"), await driver.readSequenced(0n)]).toEqual([new Uint8Array(32), []]);
      } finally {
        await driver.close();
      }
    }));
});

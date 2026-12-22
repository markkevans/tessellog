import {
  describeAntispamStore,
  describeExpiringLease,
  describeLogDriver,
  describeLogDriverRestarts,
  describeSharedAntispamStore,
} from "@tessellog/driver-conformance";
import { createD1AntispamStore, openCloudflareDriver } from "../src/index.js";
import { freshCloudflare } from "./fixtures/miniflare.js";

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

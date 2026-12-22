import { Miniflare } from "miniflare";
import type { D1DatabaseLike, R2BucketLike } from "../../src/index.js";

export type Cloudflare = {
  readonly bucket: R2BucketLike;
  readonly db: D1DatabaseLike;
  readonly dispose: () => Promise<void>;
};

export const freshCloudflare = async (): Promise<Cloudflare> => {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "tessellog",
          compatibilityDate: "2026-08-01",
          manifest: {
            mainModule: "index.js",
            modules: { "index.js": { type: "esm", contents: "export default { fetch() { return new Response('tessellog') } }" } },
          },
          env: { LOG: { type: "r2" }, DB: { type: "d1" } },
        },
      },
    ],
  });
  try {
    return {
      bucket: await mf.getR2Bucket("LOG"),
      db: await mf.getD1Database("DB"),
      dispose: () => mf.dispose(),
    };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
};

export const withCloudflare = async (test: (cloudflare: Cloudflare) => Promise<void>): Promise<void> => {
  const cloudflare = await freshCloudflare();
  try {
    await test(cloudflare);
  } finally {
    await cloudflare.dispose();
  }
};

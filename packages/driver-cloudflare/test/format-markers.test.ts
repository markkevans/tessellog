import { describe, expect, it } from "vitest";
import { createD1AntispamStore, openCloudflareDriver } from "../src/index.js";
import { withCloudflare, type Cloudflare } from "./fixtures/miniflare.js";

const bucketMarker = async ({ bucket }: Cloudflare): Promise<string | undefined> => {
  const object = await bucket.get(".state/format");
  return object === null ? undefined : new TextDecoder().decode(await object.arrayBuffer());
};

const markBucket = async ({ bucket }: Cloudflare, marker: string): Promise<void> => {
  await bucket.put(".state/format", new TextEncoder().encode(marker));
};

const openDriver = ({ bucket, db }: Cloudflare) => openCloudflareDriver({ bucket, db });

const FormatRow = (value: unknown): string | undefined =>
  typeof value === "object" && value !== null && "marker" in value && typeof value.marker === "string" ? value.marker : undefined;

const tableMarker = async ({ db }: Cloudflare): Promise<string | undefined> =>
  FormatRow(await db.prepare("SELECT marker FROM tessellog_format WHERE kind = 'antispam'").first());

const markTable = async ({ db }: Cloudflare, marker: string): Promise<void> => {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS tessellog_format (kind TEXT PRIMARY KEY, marker TEXT NOT NULL)"),
    db.prepare("INSERT INTO tessellog_format (kind, marker) VALUES ('antispam', ?)").bind(marker),
  ]);
};

describe("the Cloudflare log's format marker", () => {
  it("is written to the bucket when the log is created, and lets it open again", () =>
    withCloudflare(async (cloudflare) => {
      await (await openDriver(cloudflare)).close();
      await (await openDriver(cloudflare)).close();
      expect(await bucketMarker(cloudflare)).toBe("tessellog log format 1\n");
    }), 30_000);

  it("refuses a log in a newer format, and gives up the lease so the log can be opened once it's fixed", () =>
    withCloudflare(async (cloudflare) => {
      await markBucket(cloudflare, "tessellog log format 2\n");
      await expect(openDriver(cloudflare)).rejects.toEqual(
        new Error("the R2 bucket is in tessellog log format 2, written by a newer tessellog: this release reads format 1"),
      );
      await markBucket(cloudflare, "tessellog log format 1\n");
      await (await openDriver(cloudflare)).close();
    }), 30_000);
});

describe("the D1 antispam store's format marker", () => {
  it("is written to the database when the store is created, and lets it open again", () =>
    withCloudflare(async (cloudflare) => {
      await createD1AntispamStore({ db: cloudflare.db });
      await createD1AntispamStore({ db: cloudflare.db });
      expect(await tableMarker(cloudflare)).toBe("tessellog antispam format 1\n");
    }), 30_000);

  it("refuses a store in a newer format", () =>
    withCloudflare(async (cloudflare) => {
      await markTable(cloudflare, "tessellog antispam format 2\n");
      await expect(createD1AntispamStore({ db: cloudflare.db })).rejects.toEqual(
        new Error("the D1 database is in tessellog antispam format 2, written by a newer tessellog: this release reads format 1"),
      );
    }), 30_000);

  it("refuses a marker that isn't an antispam store's", () =>
    withCloudflare(async (cloudflare) => {
      await markTable(cloudflare, "tessellog witness format 1\n");
      await expect(createD1AntispamStore({ db: cloudflare.db })).rejects.toEqual(
        new Error("the D1 database has a format marker that isn't a tessellog antispam store's: the tessellog_format row for antispam"),
      );
    }), 30_000);
});

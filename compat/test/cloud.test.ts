import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { AntispamStore } from "@tessellog/appender/driver";
import { createLogReader } from "@tessellog/appender";
import { createDynamoAntispamStore } from "@tessellog/driver-aws";
import { createD1AntispamStore } from "@tessellog/driver-cloudflare";
import type { LeasedDriver } from "@tessellog/driver-object-store";
import { describe, expect, it } from "vitest";
import { AwsDump, dumpAws, loadAws, openLog as openAwsLog, withFreshAws, writeAwsStores } from "../writers/aws.js";
import { CloudflareDump, dumpCloudflare, loadCloudflare, openLog as openCloudflareLog, withFreshCloudflare, writeCloudflareStores } from "../writers/cloudflare.js";
import { SEQUENCED } from "../writers/log.js";
import { continueLog, expectedEntries, recognisesAndFollows, streamedEntries } from "./continuing.js";

const fixture = async (name: string): Promise<unknown> => JSON.parse(await readFile(fileURLToPath(new URL(`../format-1/${name}`, import.meta.url)), "utf8"));

type Storage<S, D extends { readonly objects: Readonly<Record<string, string>> }> = {
  readonly name: string;
  readonly fixture: () => Promise<D>;
  readonly fresh: <T>(use: (storage: S) => Promise<T>) => Promise<T>;
  readonly write: (storage: S) => Promise<void>;
  readonly dump: (storage: S) => Promise<D>;
  readonly load: (storage: S, dump: D) => Promise<void>;
  readonly open: (storage: S) => Promise<LeasedDriver>;
  readonly antispam: (storage: S) => Promise<AntispamStore>;
};

const withoutMarker = <D extends { readonly objects: Readonly<Record<string, string>> }>(dump: D): D => ({
  ...dump,
  objects: Object.fromEntries(Object.entries(dump.objects).filter(([key]) => key !== ".state/format")),
});

const closing = async <T>(driver: LeasedDriver, use: (driver: LeasedDriver) => Promise<T>): Promise<T> => {
  try {
    return await use(driver);
  } finally {
    await driver.close();
  }
};

const describeStorage = <S, D extends { readonly objects: Readonly<Record<string, string>> }>(storage: Storage<S, D>): void => {
  describe(`format 1 of the ${storage.name} stores`, () => {
    it("is what this release writes, byte for byte", () =>
      storage.fresh(async (fresh) => {
        await storage.write(fresh);
        expect(await storage.dump(fresh)).toEqual(await storage.fixture());
      }), 60_000);

    it("opens a format 1 log, integrates what it had sequenced, and grows it consistently with its last checkpoint", () =>
      storage.fresh(async (fresh) => {
        await storage.load(fresh, await storage.fixture());
        await closing(await storage.open(fresh), (driver) => continueLog(driver, 5));
        const entries = await closing(await storage.open(fresh), (driver) => streamedEntries(createLogReader({ driver })));
        expect(entries).toEqual(expectedEntries(SEQUENCED + 5));
      }), 60_000);

    it("opens a log written before format markers as format 1, and marks it", () =>
      storage.fresh(async (fresh) => {
        await storage.load(fresh, withoutMarker(await storage.fixture()));
        await closing(await storage.open(fresh), (driver) => continueLog(driver, 0));
        expect((await storage.dump(fresh)).objects[".state/format"]).toBe(Buffer.from("tessellog log format 1\n").toString("base64"));
      }), 60_000);

    it("recognises entries its format 1 antispam store recorded, and follows on from them", () =>
      storage.fresh(async (fresh) => {
        await storage.load(fresh, await storage.fixture());
        await closing(await storage.open(fresh), async (driver) => recognisesAndFollows(driver, await storage.antispam(fresh)));
      }), 60_000);
  });
};

describeStorage({
  name: "AWS",
  fixture: async () => AwsDump.parse(await fixture("aws.json")),
  fresh: withFreshAws,
  write: writeAwsStores,
  dump: dumpAws,
  load: loadAws,
  open: openAwsLog,
  antispam: ({ dynamo, table }) => createDynamoAntispamStore({ client: dynamo, table }),
});

describeStorage({
  name: "Cloudflare",
  fixture: async () => CloudflareDump.parse(await fixture("cloudflare.json")),
  fresh: withFreshCloudflare,
  write: writeCloudflareStores,
  dump: dumpCloudflare,
  load: loadCloudflare,
  open: openCloudflareLog,
  antispam: ({ db }) => createD1AntispamStore({ db }),
});

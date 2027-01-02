import { createD1AntispamStore, openCloudflareDriver, type D1DatabaseLike, type R2BucketLike } from "@tessellog/driver-cloudflare";
import { Miniflare } from "miniflare";
import { z } from "zod";
import { writeAntispam, writeLog } from "./log.js";

const Column = z.strictObject({ name: z.string(), type: z.enum(["INTEGER", "TEXT", "BLOB"]) });
const Table = z.strictObject({ name: z.string(), schema: z.string(), columns: z.array(Column), rows: z.array(z.array(z.string())) });

export const CloudflareDump = z.strictObject({ objects: z.record(z.string(), z.base64()), tables: z.array(Table) });

export type CloudflareDump = z.infer<typeof CloudflareDump>;

export type Cloudflare = { readonly bucket: R2BucketLike; readonly db: D1DatabaseLike };

export const withFreshCloudflare = async <T>(use: (cloudflare: Cloudflare) => Promise<T>): Promise<T> => {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "compat",
          compatibilityDate: "2026-08-01",
          manifest: {
            mainModule: "index.js",
            modules: { "index.js": { type: "esm", contents: "export default { fetch() { return new Response('compat') } }" } },
          },
          env: { LOG_BUCKET: { type: "r2" }, LOG_DB: { type: "d1" } },
        },
      },
    ],
  });
  try {
    return await use({ bucket: await mf.getR2Bucket("LOG_BUCKET"), db: await mf.getD1Database("LOG_DB") });
  } finally {
    await mf.dispose();
  }
};

export const openLog = ({ bucket, db }: Cloudflare) => openCloudflareDriver({ bucket, db });

export const writeCloudflareStores = async (cloudflare: Cloudflare): Promise<void> => {
  const driver = await openLog(cloudflare);
  try {
    await writeLog(driver);
  } finally {
    await driver.close();
  }
  await writeAntispam(await createD1AntispamStore({ db: cloudflare.db }));
};

const keysIn = async (bucket: R2BucketLike, cursor?: string): Promise<readonly string[]> => {
  const listed = await bucket.list({ prefix: "", ...(cursor === undefined ? {} : { cursor }) });
  const keys = listed.objects.map(({ key }) => key);
  return listed.truncated ? [...keys, ...(await keysIn(bucket, listed.cursor))] : keys;
};

const TableRow = z.object({ name: z.string(), sql: z.string() });
const ColumnRow = z.object({ name: z.string(), type: z.string() });
const Cells = z.record(z.string(), z.string());

const selected = ({ name, type }: z.infer<typeof Column>): string =>
  type === "BLOB" ? `hex(${name}) AS ${name}` : type === "INTEGER" ? `CAST(${name} AS TEXT) AS ${name}` : name;

const dumpTable = async (db: D1DatabaseLike, { name, sql }: z.infer<typeof TableRow>): Promise<z.infer<typeof Table>> => {
  const columns = z
    .array(ColumnRow)
    .parse((await db.prepare(`PRAGMA table_info(${name})`).all()).results)
    .map((column) => Column.parse(column));
  const rows = (await db.prepare(`SELECT ${columns.map(selected).join(", ")} FROM ${name}`).all()).results.map((row) => {
    const cells = Cells.parse(row);
    return columns.map((column) => cells[column.name] ?? "");
  });
  return { name, schema: sql, columns, rows: rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) };
};

const renamedPayloads = (tables: readonly z.infer<typeof Table>[]): ReadonlyMap<string, string> => {
  const batches = tables.find(({ name }) => name === "tessellog_batches");
  const column = (name: string): number => batches?.columns.findIndex((found) => found.name === name) ?? -1;
  return new Map((batches?.rows ?? []).map((row) => [row[column("payload")] ?? "", `.state/sequenced/batch-${row[column("first_index")] ?? ""}`] as const));
};

export const dumpCloudflare = async ({ bucket, db }: Cloudflare): Promise<CloudflareDump> => {
  const names = z
    .array(TableRow)
    .parse((await db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name LIKE 'tessellog_%' AND name != 'tessellog_lease' ORDER BY name").all()).results);
  const dumped = await Promise.all(names.map((table) => dumpTable(db, table)));
  const renamed = renamedPayloads(dumped);
  const rename = (key: string): string => renamed.get(key) ?? key;
  const objects = await Promise.all(
    (await keysIn(bucket)).map(async (key) => {
      const object = await bucket.get(key);
      return [rename(key), Buffer.from(object === null ? new ArrayBuffer(0) : await object.arrayBuffer()).toString("base64")] as const;
    }),
  );
  return {
    objects: Object.fromEntries([...objects].sort(([a], [b]) => a.localeCompare(b))),
    tables: dumped.map((table) => ({ ...table, rows: table.rows.map((row) => row.map(rename)) })),
  };
};

const bound = (type: z.infer<typeof Column>["type"], value: string): unknown =>
  type === "BLOB" ? new Uint8Array(Buffer.from(value, "hex")) : value;

const placeholder = ({ type }: z.infer<typeof Column>): string => (type === "INTEGER" ? "CAST(? AS INTEGER)" : "?");

export const loadCloudflare = async ({ bucket, db }: Cloudflare, dump: CloudflareDump): Promise<void> => {
  await Promise.all(Object.entries(dump.objects).map(([key, body]) => bucket.put(key, new Uint8Array(Buffer.from(body, "base64")))));
  await db.batch(dump.tables.map(({ schema }) => db.prepare(schema)));
  await db.batch(
    dump.tables.flatMap(({ name, columns, rows }) =>
      rows.map((row) =>
        db
          .prepare(`INSERT INTO ${name} (${columns.map((column) => column.name).join(", ")}) VALUES (${columns.map(placeholder).join(", ")})`)
          .bind(...row.map((value, i) => bound(columns[i]?.type ?? "TEXT", value))),
      ),
    ),
  );
};

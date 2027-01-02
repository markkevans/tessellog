import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dumpAws, withFreshAws, writeAwsStores } from "./writers/aws.js";
import { writeEvidenceStores } from "./writers/evidence.js";
import { dumpCloudflare, withFreshCloudflare, writeCloudflareStores } from "./writers/cloudflare.js";
import { writePosixStores } from "./writers/posix.js";

const fixtures = fileURLToPath(new URL("format-1", import.meta.url));

const asJson = (path: string, dump: () => Promise<unknown>) => async (): Promise<void> => {
  await mkdir(fixtures, { recursive: true });
  await writeFile(path, `${JSON.stringify(await dump(), null, 2)}\n`);
};

const writers = [
  { path: join(fixtures, "posix"), write: () => writePosixStores(join(fixtures, "posix")) },
  { path: join(fixtures, "evidence"), write: () => writeEvidenceStores(join(fixtures, "evidence")) },
  {
    path: join(fixtures, "aws.json"),
    write: asJson(join(fixtures, "aws.json"), () =>
      withFreshAws(async (aws) => {
        await writeAwsStores(aws);
        return dumpAws(aws);
      }),
    ),
  },
  {
    path: join(fixtures, "cloudflare.json"),
    write: asJson(join(fixtures, "cloudflare.json"), () =>
      withFreshCloudflare(async (cloudflare) => {
        await writeCloudflareStores(cloudflare);
        return dumpCloudflare(cloudflare);
      }),
    ),
  },
];

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

await writers.reduce(async (previous, { path, write }) => {
  await previous;
  if (await exists(path)) {
    console.log(`${path} already exists: fixtures are never rewritten (ADR 19)`);
    return;
  }
  await write();
  console.log(`wrote ${path}`);
}, Promise.resolve());

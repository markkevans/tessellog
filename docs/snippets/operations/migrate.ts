import { createMigrationTarget } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import type { NoteVerifier } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

export const migrate = async (sourceUrl: string, logVerifier: NoteVerifier) => {
  const source = createHttpFetcher({ baseUrl: sourceUrl });
  const latest = await createLogClient({ fetcher: source, logVerifier }).latestCheckpoint();
  if (!latest.ok) throw new Error(latest.error);

  const driver = await openPosixDriver({ root: "./migrated-log" });
  const migrated = await createMigrationTarget({ driver }).migrate({
    readEntryBundle: (address) => source.readEntryBundle(address),
    sourceSize: latest.value.checkpoint.size,
    sourceRoot: latest.value.checkpoint.rootHash,
  });
  console.log(migrated.ok ? "copied and verified; start an appender on ./migrated-log" : migrated.error);
  await driver.close();
};

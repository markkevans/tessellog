import { join } from "node:path";
import { openPosixAntispamStore, openPosixDriver, openPosixWitnessStore } from "@tessellog/driver-posix";
import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";
import { INTEGRATED, ORIGIN, writeAntispam, writeLog, type WrittenLog } from "./log.js";

export { entry, INTEGRATED, ORIGIN, SEQUENCED, SIGNER_KEY, VERIFIER_KEY } from "./log.js";

const writeWitness = async (root: string, { rootHash }: WrittenLog): Promise<void> => {
  const store = await openPosixWitnessStore({ root });
  try {
    await store.advance(ORIGIN, 0n, { size: BigInt(INTEGRATED), rootHash });
  } finally {
    await store.close();
  }
};

const writeMirror = async (root: string, { checkpoint, tiles, bundle }: WrittenLog): Promise<void> => {
  const store = await openPosixMirrorStore({ root });
  try {
    await store.replacePending(ORIGIN, checkpoint, undefined);
    await store.replaceCheckpoint(ORIGIN, checkpoint, undefined);
    await Promise.all(tiles.map((tile) => store.writeTile(ORIGIN, tile, tile.hashes)));
    await store.writeEntryBundle(ORIGIN, { index: 0n, width: INTEGRATED }, bundle);
  } finally {
    await store.close();
  }
};

const writePosixLog = async (root: string): Promise<WrittenLog> => {
  const driver = await openPosixDriver({ root });
  try {
    return await writeLog(driver);
  } finally {
    await driver.close();
  }
};

export const writePosixStores = async (directory: string): Promise<void> => {
  const log = await writePosixLog(join(directory, "log"));
  await writeAntispam(await openPosixAntispamStore({ root: join(directory, "antispam") }));
  await writeWitness(join(directory, "witness"), log);
  await writeMirror(join(directory, "mirror"), log);
};

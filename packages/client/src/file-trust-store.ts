import { randomUUID } from "node:crypto";
import { open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { isNotFound } from "./not-found.js";
import type { CheckpointStore } from "./trust.js";

const LOCK_ATTEMPTS = 50;
const LOCK_RETRY_MS = 20;
const STALE_LOCK_MS = 30_000;

const readIfPresent = (path: string): Promise<string | undefined> =>
  readFile(path, "utf8").catch((error: unknown) => {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  });

const isStale = async (lock: string): Promise<boolean> =>
  stat(lock).then(
    ({ mtimeMs }) => Date.now() - mtimeMs > STALE_LOCK_MS,
    () => false,
  );

const withLock = async <T>(path: string, work: () => Promise<T>, attemptsLeft = LOCK_ATTEMPTS): Promise<T> => {
  const lock = `${path}.lock`;
  const handle = await open(lock, "wx").catch(() => undefined);
  if (handle === undefined) {
    if (await isStale(lock)) {
      await rm(lock, { force: true });
      return withLock(path, work, attemptsLeft);
    }
    if (attemptsLeft <= 1) {
      throw new Error(`the trust store ${path} is locked by another process: remove ${lock} if none is running`);
    }
    await sleep(LOCK_RETRY_MS);
    return withLock(path, work, attemptsLeft - 1);
  }
  await handle.close();
  try {
    return await work();
  } finally {
    await rm(lock, { force: true });
  }
};

export const createFileCheckpointStore = ({ path }: { readonly path: string }): CheckpointStore => ({
  load: () => readIfPresent(path),
  save: (signedCheckpoint, replaces) =>
    withLock(path, async () => {
      if ((await readIfPresent(path)) !== replaces) {
        return false;
      }
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, signedCheckpoint);
      await rename(temporary, path);
      return true;
    }),
});

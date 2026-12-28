import { mkdir, open, readFile, realpath, rm } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";

const STATE_DIRECTORY = ".state";
const LOCK_FILE = "lock";
const HOLDER = /^([1-9][0-9]*) (\S+)\n$/;

export type DirectoryLock = {
  readonly release: () => Promise<void>;
  readonly whileHeld: <A extends unknown[], R>(write: (...args: A) => Promise<R>) => (...args: A) => Promise<R>;
};

type LockOwner = {
  readonly directory: string;
  readonly holder: string;
};

const hasCode = (error: unknown, code: string): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return hasCode(error, "EPERM");
  }
};

type Holder = { readonly pid: number; readonly host: string };

const heldByThisProcess = new Set<string>();

const isLive = (holder: Holder, lockKey: string): boolean =>
  holder.pid === process.pid ? heldByThisProcess.has(lockKey) : isRunning(holder.pid);

const holderOf = async (lockPath: string): Promise<Holder | undefined> => {
  const [, pid = "", host = ""] = HOLDER.exec(await readFile(lockPath, "utf8").catch(() => "")) ?? [];
  return pid === "" ? undefined : { pid: Number(pid), host };
};

export const lockDirectory = async (
  root: string,
  { directory, holder }: LockOwner,
): Promise<DirectoryLock> => {
  await mkdir(join(root, STATE_DIRECTORY), { recursive: true });
  const lockPath = join(root, STATE_DIRECTORY, LOCK_FILE);
  const lockKey = join(await realpath(join(root, STATE_DIRECTORY)), LOCK_FILE);
  const refuse = (reason: string, cause: unknown): never => {
    throw new Error(`cannot lock ${directory} ${root}: ${reason}`, { cause });
  };
  const takeOver = async (stale: Holder): Promise<void> => {
    const claimPath = `${lockPath}.takeover-${stale.pid}`;
    const claim = await open(claimPath, "wx").catch((error: unknown) =>
      refuse(`another process is taking over the lock left by process ${stale.pid}; remove ${claimPath} if none is`, error),
    );
    try {
      const current = await holderOf(lockPath);
      if (current?.pid === stale.pid && current.host === stale.host) {
        await rm(lockPath, { force: true });
      }
    } finally {
      await claim.close();
      await rm(claimPath, { force: true });
    }
  };
  const acquire = async (): Promise<void> => {
    const handle = await open(lockPath, "wx").catch(async (error: unknown) => {
      const holder = await holderOf(lockPath);
      if (holder === undefined) {
        return refuse(`remove ${lockPath} if no writer is running`, error);
      }
      if (holder.host !== hostname()) {
        return refuse(`process ${holder.pid} on ${holder.host} holds it; remove ${lockPath} if no writer is running there`, error);
      }
      if (isLive(holder, lockKey)) {
        return refuse(`process ${holder.pid} on ${holder.host} is using it`, error);
      }
      await takeOver(holder);
      return undefined;
    });
    if (handle === undefined) {
      return acquire();
    }
    await handle.writeFile(`${process.pid} ${hostname()}\n`);
    await handle.close();
    heldByThisProcess.add(lockKey);
  };
  await acquire();
  let released = false;
  return {
    release: async () => {
      released = true;
      heldByThisProcess.delete(lockKey);
      await rm(lockPath, { force: true });
    },
    whileHeld:
      (write) =>
      async (...args) => {
        if (released) {
          throw new Error(`the ${holder} is closed`);
        }
        return write(...args);
      },
  };
};

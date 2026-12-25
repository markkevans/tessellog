import { mkdir, open, readFile, rm } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";

const STATE_DIRECTORY = ".state";
const LOCK_FILE = "lock";
const HOLDER = /^([1-9][0-9]*) (\S+)\n$/;

export type DirectoryLock = {
  readonly release: () => Promise<void>;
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

const isLive = (holder: Holder, lockPath: string): boolean =>
  holder.pid === process.pid ? heldByThisProcess.has(lockPath) : isRunning(holder.pid);

const holderOf = async (lockPath: string): Promise<Holder | undefined> => {
  const [, pid = "", host = ""] = HOLDER.exec(await readFile(lockPath, "utf8").catch(() => "")) ?? [];
  return pid === "" ? undefined : { pid: Number(pid), host };
};

export const lockDirectory = async (root: string, description = "log directory"): Promise<DirectoryLock> => {
  await mkdir(join(root, STATE_DIRECTORY), { recursive: true });
  const lockPath = join(root, STATE_DIRECTORY, LOCK_FILE);
  const refuse = (reason: string, cause: unknown): never => {
    throw new Error(`cannot lock ${description} ${root}: ${reason}`, { cause });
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
      if (isLive(holder, lockPath)) {
        return refuse(`process ${holder.pid} on ${holder.host} is using it`, error);
      }
      await rm(lockPath, { force: true });
      return undefined;
    });
    if (handle === undefined) {
      return acquire();
    }
    await handle.writeFile(`${process.pid} ${hostname()}\n`);
    await handle.close();
    heldByThisProcess.add(lockPath);
  };
  await acquire();
  return {
    release: async () => {
      heldByThisProcess.delete(lockPath);
      await rm(lockPath, { force: true });
    },
  };
};

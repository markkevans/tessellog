import { formatCheckpoint, signNote, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import type { LogDriver, TreeState } from "./log-driver.js";
import { openStoredCheckpoint, requireConsistent } from "./published.js";
import { sameContent } from "./same-content.js";
import { requireTilesReproduce } from "./tile-reading.js";
import type { Witnessed } from "./witnessing.js";
import { serialTasks } from "./serial-tasks.js";

type PublisherOptions = {
  readonly driver: LogDriver;
  readonly signers: readonly NoteSigner[];
  readonly logVerifier: NoteVerifier;
  readonly firstPublication: boolean;
  readonly origin: string;
  readonly republishInterval: number;
  readonly witnessed: Witnessed;
  readonly onPublished: (checkpoint: Uint8Array, size: bigint) => void;
};

type Publication = { readonly size: bigint; readonly rootHash: Uint8Array; readonly at: number; readonly checkpoint: Uint8Array };

type Anchor = { readonly replaces: Uint8Array | undefined; readonly previous: TreeState | undefined };

const noStoredCheckpoint = (size: bigint): string =>
  `no checkpoint is stored, but the tree already holds ${size} entries: if this storage was just filled by a migration, start the appender once with firstPublication: true; otherwise the checkpoint has been deleted, so restore it rather than signing a new one`;

type Publisher = {
  readonly publish: (now: number) => Promise<void>;
  readonly latest: () => Publication | undefined;
};

const createPublisher = ({
  driver,
  signers,
  logVerifier,
  firstPublication,
  origin,
  republishInterval,
  witnessed,
  onPublished,
  onError,
}: PublisherOptions & { readonly onError: (error: unknown) => void }): Publisher => {
  let last: Publication | undefined;
  const isDue = (size: bigint, now: number): boolean =>
    last === undefined || last.size !== size || now - last.at >= republishInterval;
  const anchorFor = async (tree: TreeState): Promise<Anchor> => {
    if (last !== undefined) {
      return { replaces: last.checkpoint, previous: last };
    }
    const stored = await driver.readCheckpoint();
    if (stored !== undefined) {
      return { replaces: stored, previous: await openStoredCheckpoint(stored, origin, logVerifier) };
    }
    if (tree.size > 0n && !firstPublication) {
      throw new Error(noStoredCheckpoint(tree.size));
    }
    return { replaces: undefined, previous: undefined };
  };
  const signAndWitness = async ({ size, rootHash }: TreeState): Promise<Uint8Array> => {
    const signed = await signNote({ text: formatCheckpoint({ origin, size, rootHash, extensions: [] }), signers });
    if (!signed.ok) {
      throw new Error(`cannot sign checkpoint: ${signed.error}`);
    }
    return new TextEncoder().encode(await witnessed(signed.value, size));
  };
  const store = (checkpoint: Uint8Array, replaces: Uint8Array | undefined): Promise<void> =>
    driver.writeCheckpoint(checkpoint, replaces).catch(async (error: unknown) => {
      if (!sameContent(await driver.readCheckpoint(), checkpoint)) {
        throw error;
      }
      onError(error);
    });
  const publish = async (now: number): Promise<void> => {
    const tree = await driver.readTreeState();
    if (!isDue(tree.size, now)) {
      return;
    }
    await requireTilesReproduce(driver, tree);
    const { replaces, previous } = await anchorFor(tree);
    if (previous !== undefined) {
      await requireConsistent(driver, previous, tree);
    }
    const checkpoint = await signAndWitness(tree);
    await store(checkpoint, replaces);
    last = { ...tree, at: now, checkpoint };
    onPublished(checkpoint, tree.size);
  };
  return { publish, latest: () => last };
};

export type Publishing = {
  readonly stop: () => Promise<void>;
  readonly publishedSize: () => bigint | undefined;
  readonly publishNow: () => Promise<void>;
  readonly lastPublishedAt: () => number | undefined;
  readonly awaitPublication: (index: bigint, options?: AwaitOptions) => Promise<Uint8Array>;
};

export type AwaitOptions = { readonly signal?: AbortSignal };

type Waiter = {
  readonly index: bigint;
  readonly resolve: (checkpoint: Uint8Array) => void;
  readonly reject: (reason: unknown) => void;
};

const unpublished = (index: bigint): Error => new Error(`appender shut down before index ${index} was published`);

export const startPublishing = ({
  interval,
  onError,
  ...publisher
}: PublisherOptions & {
  readonly interval: number;
  readonly onError: (error: unknown) => void;
}): Publishing => {
  const { publish, latest } = createPublisher({ ...publisher, onError });
  const tasks = serialTasks(onError);
  let waiters: readonly Waiter[] = [];
  let stopped = false;
  const covering = (index: bigint): Uint8Array | undefined => {
    const published = latest();
    return published !== undefined && index < published.size ? published.checkpoint : undefined;
  };
  const settleWaiters = (): void => {
    const remaining = waiters.filter(({ index, resolve }) => {
      const checkpoint = covering(index);
      if (checkpoint === undefined) {
        return true;
      }
      resolve(checkpoint);
      return false;
    });
    waiters = remaining;
  };
  const publishAndSettle = (): void => {
    tasks.run(async () => {
      await publish(Date.now());
      settleWaiters();
    });
  };
  const timer = setInterval(publishAndSettle, interval);
  return {
    stop: async () => {
      clearInterval(timer);
      publishAndSettle();
      await tasks.idle();
      stopped = true;
      waiters.forEach(({ index, reject }) => reject(unpublished(index)));
      waiters = [];
    },
    publishedSize: () => latest()?.size,
    publishNow: () =>
      new Promise<void>((resolve, reject) => {
        tasks.run(async () => {
          await publish(Date.now()).then(() => {
            settleWaiters();
            resolve();
          }, reject);
        });
      }),
    lastPublishedAt: () => latest()?.at,
    awaitPublication: (index, { signal } = {}) => {
      if (index < 0n) {
        return Promise.reject(new RangeError(`index must not be negative, got ${index}`));
      }
      const checkpoint = covering(index);
      if (checkpoint !== undefined) {
        return Promise.resolve(checkpoint);
      }
      if (stopped) {
        return Promise.reject(unpublished(index));
      }
      if (signal?.aborted) {
        return Promise.reject(signal.reason);
      }
      return new Promise((resolve, reject) => {
        const releasing =
          <T>(settle: (value: T) => void) =>
          (value: T): void => {
            signal?.removeEventListener("abort", abandon);
            settle(value);
          };
        const waiter: Waiter = { index, resolve: releasing(resolve), reject: releasing(reject) };
        const abandon = (): void => {
          waiters = waiters.filter((candidate) => candidate !== waiter);
          reject(signal?.reason);
        };
        waiters = [...waiters, waiter];
        signal?.addEventListener("abort", abandon, { once: true });
      });
    },
  };
};

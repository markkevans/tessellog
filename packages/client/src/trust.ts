import type { Checkpoint, Result } from "@tessellog/core";

export type CheckpointStore = {
  readonly load: () => Promise<Checkpoint | undefined>;
  readonly save: (checkpoint: Checkpoint) => Promise<void>;
};

export const createMemoryCheckpointStore = (initial?: Checkpoint): CheckpointStore => {
  let trusted = initial;
  return {
    load: () => Promise.resolve(trusted),
    save: (checkpoint) => {
      trusted = checkpoint;
      return Promise.resolve();
    },
  };
};

type ConsistencyCheck = (older: Checkpoint, newer: Checkpoint) => Promise<Result<void>>;

const attempt = <T>(work: () => Promise<T>, failure: string): Promise<Result<T>> =>
  work().then(
    (value) => ({ ok: true, value }),
    (error: Error) => ({ ok: false, error: `${failure}: ${error.message}` }),
  );

export const checkAgainstTrust =
  (store: CheckpointStore | undefined, checkConsistency: ConsistencyCheck) =>
  async (latest: Checkpoint): Promise<Result<void>> => {
    if (store === undefined) {
      return { ok: true, value: undefined };
    }
    const loaded = await attempt(() => store.load(), "cannot read the trusted checkpoint");
    if (!loaded.ok) {
      return loaded;
    }
    const trusted = loaded.value;
    if (trusted !== undefined) {
      const stale = latest.size < trusted.size;
      const [older, newer] = stale ? [latest, trusted] : [trusted, latest];
      const consistent = await checkConsistency(older, newer);
      if (!consistent.ok) {
        return {
          ok: false,
          error: `log is inconsistent with the trusted checkpoint of size ${trusted.size}: ${consistent.error}`,
        };
      }
      if (stale) {
        return consistent;
      }
    }
    return attempt(() => store.save(latest), "cannot save the trusted checkpoint");
  };

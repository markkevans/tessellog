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

export type ConsistencyCheck = (older: Checkpoint, newer: Checkpoint) => Promise<Result<void>>;

export type Comparison = {
  readonly trusted: Checkpoint | undefined;
  readonly stale: boolean;
};

const attempt = <T>(work: () => Promise<T>, failure: string): Promise<Result<T>> =>
  work().then(
    (value) => ({ ok: true, value }),
    (error: Error) => ({ ok: false, error: `${failure}: ${error.message}` }),
  );

export const compareWithTrusted = async (
  store: CheckpointStore,
  latest: Checkpoint,
  checkConsistency: ConsistencyCheck,
): Promise<Result<Comparison>> => {
  const loaded = await attempt(() => store.load(), "cannot read the trusted checkpoint");
  if (!loaded.ok) {
    return loaded;
  }
  const trusted = loaded.value;
  if (trusted === undefined) {
    return { ok: true, value: { trusted, stale: false } };
  }
  const stale = latest.size < trusted.size;
  const [older, newer] = stale ? [latest, trusted] : [trusted, latest];
  const consistent = await checkConsistency(older, newer);
  return consistent.ok
    ? { ok: true, value: { trusted, stale } }
    : { ok: false, error: `log is inconsistent with the trusted checkpoint of size ${trusted.size}: ${consistent.error}` };
};

export const saveTrusted = (store: CheckpointStore, checkpoint: Checkpoint): Promise<Result<void>> =>
  attempt(() => store.save(checkpoint), "cannot save the trusted checkpoint");

export const checkAgainstTrust =
  (store: CheckpointStore | undefined, checkConsistency: ConsistencyCheck) =>
  async (latest: Checkpoint): Promise<Result<void>> => {
    if (store === undefined) {
      return { ok: true, value: undefined };
    }
    const compared = await compareWithTrusted(store, latest, checkConsistency);
    if (!compared.ok) {
      return compared;
    }
    return compared.value.stale ? { ok: true, value: undefined } : saveTrusted(store, latest);
  };

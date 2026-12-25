import { messageOf, parseCheckpoint, type Checkpoint, type OpenedCheckpoint, type Result } from "@tessellog/core";

export type CheckpointStore = {
  readonly load: () => Promise<string | undefined>;
  readonly save: (signedCheckpoint: string, replaces: string | undefined) => Promise<boolean>;
};

export const createMemoryCheckpointStore = (initial?: string): CheckpointStore => {
  let trusted = initial;
  return {
    load: () => Promise.resolve(trusted),
    save: (signedCheckpoint, replaces) => {
      if (trusted !== replaces) {
        return Promise.resolve(false);
      }
      trusted = signedCheckpoint;
      return Promise.resolve(true);
    },
  };
};

const ATTEMPTS = 3;

export type ConsistencyCheck = (older: Checkpoint, newer: Checkpoint) => Promise<Result<void>>;

export type Comparison = {
  readonly trusted: Checkpoint | undefined;
  readonly loaded: string | undefined;
  readonly stale: boolean;
};

const attempt = <T>(work: () => Promise<T>, failure: string): Promise<Result<T>> =>
  work().then(
    (value) => ({ ok: true, value }),
    (error: unknown) => ({ ok: false, error: `${failure}: ${messageOf(error)}` }),
  );

const signedTextOf = ({ note }: OpenedCheckpoint): string =>
  `${note.text}\n${[...note.verifiedSignatures, ...note.unverifiedSignatures].map(({ name, base64 }) => `\u2014 ${name} ${base64}\n`).join("")}`;

const trustedCheckpointIn = (text: string): Result<Checkpoint> => {
  const blank = text.indexOf("\n\n");
  const parsed = parseCheckpoint(blank < 0 ? text : text.slice(0, blank + 1));
  return parsed.ok ? parsed : { ok: false, error: `the trusted checkpoint is damaged: ${parsed.error}` };
};

export const compareWithTrusted = async (
  store: CheckpointStore,
  latest: Checkpoint,
  checkConsistency: ConsistencyCheck,
): Promise<Result<Comparison>> => {
  const loaded = await attempt(() => store.load(), "cannot read the trusted checkpoint");
  if (!loaded.ok) {
    return loaded;
  }
  if (loaded.value === undefined) {
    return { ok: true, value: { trusted: undefined, loaded: undefined, stale: false } };
  }
  const read = trustedCheckpointIn(loaded.value);
  if (!read.ok) {
    return read;
  }
  const trusted = read.value;
  const stale = latest.size < trusted.size;
  const [older, newer] = stale ? [latest, trusted] : [trusted, latest];
  const consistent = await checkConsistency(older, newer);
  return consistent.ok
    ? { ok: true, value: { trusted, loaded: loaded.value, stale } }
    : { ok: false, error: `log is inconsistent with the trusted checkpoint of size ${trusted.size}: ${consistent.error}` };
};

export const saveTrusted = (store: CheckpointStore, opened: OpenedCheckpoint, replaces: string | undefined): Promise<Result<boolean>> =>
  attempt(() => store.save(signedTextOf(opened), replaces), "cannot save the trusted checkpoint");

export const checkAgainstTrust =
  (store: CheckpointStore | undefined, checkConsistency: ConsistencyCheck) =>
  async (latest: OpenedCheckpoint): Promise<Result<void>> => {
    if (store === undefined) {
      return { ok: true, value: undefined };
    }
    const settle = async (attemptsLeft: number): Promise<Result<void>> => {
      const compared = await compareWithTrusted(store, latest.checkpoint, checkConsistency);
      if (!compared.ok || compared.value.stale) {
        return compared.ok ? { ok: true, value: undefined } : compared;
      }
      const saved = await saveTrusted(store, latest, compared.value.loaded);
      if (!saved.ok || saved.value) {
        return saved.ok ? { ok: true, value: undefined } : saved;
      }
      return attemptsLeft > 1
        ? settle(attemptsLeft - 1)
        : { ok: false, error: "the trusted checkpoint kept changing while it was being checked" };
    };
    return settle(ATTEMPTS);
  };

import { messageOf, parseCheckpoint, type Checkpoint, type OpenedCheckpoint, type Result } from "@tessellog/core";

export type CheckpointStore = {
  readonly load: () => Promise<string | undefined>;
  readonly save: (signedCheckpoint: string) => Promise<void>;
};

export const createMemoryCheckpointStore = (initial?: string): CheckpointStore => {
  let trusted = initial;
  return {
    load: () => Promise.resolve(trusted),
    save: (signedCheckpoint) => {
      trusted = signedCheckpoint;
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
    return { ok: true, value: { trusted: undefined, stale: false } };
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
    ? { ok: true, value: { trusted, stale } }
    : { ok: false, error: `log is inconsistent with the trusted checkpoint of size ${trusted.size}: ${consistent.error}` };
};

export const saveTrusted = (store: CheckpointStore, opened: OpenedCheckpoint): Promise<Result<void>> =>
  attempt(() => store.save(signedTextOf(opened)), "cannot save the trusted checkpoint");

export const checkAgainstTrust =
  (store: CheckpointStore | undefined, checkConsistency: ConsistencyCheck) =>
  async (latest: OpenedCheckpoint): Promise<Result<void>> => {
    if (store === undefined) {
      return { ok: true, value: undefined };
    }
    const compared = await compareWithTrusted(store, latest.checkpoint, checkConsistency);
    if (!compared.ok) {
      return compared;
    }
    return compared.value.stale ? { ok: true, value: undefined } : saveTrusted(store, latest);
  };

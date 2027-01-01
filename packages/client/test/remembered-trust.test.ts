import { formatCheckpoint, noteText, parseCheckpoint, signNote, type Checkpoint } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createHttpFetcher, createLogClient, createMemoryCheckpointStore, type CheckpointStore } from "../src/index.js";
import { clientFor, proofMakerFor } from "./fixtures/client.js";
import { logSigner, logVerifier, signerFor, WITNESS_SKEY } from "./fixtures/keys.js";
import { latestCheckpointOf } from "./fixtures/opened.js";
import { BASE_URL, entriesFor, fakeServer, servedLog } from "./fixtures/served-log.js";

const checkpointOf = async (entries: readonly Uint8Array[]): Promise<Checkpoint> =>
  latestCheckpointOf(clientFor((await servedLog(entries)).files));

const bodyOf = (text: string): Checkpoint => {
  const parsed = parseCheckpoint(noteText(text));
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

const trustedIn = async (store: CheckpointStore): Promise<Checkpoint | undefined> => {
  const text = await store.load();
  return text === undefined ? undefined : bodyOf(text);
};

const trustingClient = (files: ReadonlyMap<string, Uint8Array>, trustStore: CheckpointStore) =>
  createLogClient({
    fetcher: createHttpFetcher({ baseUrl: BASE_URL, fetch: fakeServer(files).fetch }),
    logVerifier: logVerifier(),
    trustStore,
  });

const staleFiles = async (entries: readonly Uint8Array[], servedSize: number) => {
  const { files } = await servedLog(entries);
  const stale = await servedLog(entries.slice(0, servedSize));
  const checkpoint = stale.files.get("checkpoint");
  if (checkpoint === undefined) {
    throw new Error("the stale log has no checkpoint");
  }
  return new Map([...files, ["checkpoint", checkpoint]]);
};

const failingStore = (overrides: Partial<CheckpointStore>): CheckpointStore => ({
  ...createMemoryCheckpointStore(),
  ...overrides,
});

describe("naming the log", () => {
  it("takes the log's origin from its verifier key when none is given", async () => {
    const { files } = await servedLog(entriesFor(3));
    const client = createLogClient({
      fetcher: createHttpFetcher({ baseUrl: BASE_URL, fetch: fakeServer(files).fetch }),
      logVerifier: logVerifier(),
    });
    const latest = await client.latestCheckpoint();
    expect(latest.ok && latest.value.checkpoint.size).toBe(3n);
  });
});

describe("remembering the checkpoint a client trusts", () => {
  it("trusts the first checkpoint it sees", async () => {
    const { files } = await servedLog(entriesFor(10));
    const store = createMemoryCheckpointStore();
    await trustingClient(files, store).latestCheckpoint();
    expect((await trustedIn(store))?.size).toBe(10n);
  });

  it("moves its trust forward when the log grows consistently", async () => {
    const entries = entriesFor(300);
    const store = createMemoryCheckpointStore(formatCheckpoint(await checkpointOf(entries.slice(0, 10))));
    const { files } = await servedLog(entries);
    const latest = await trustingClient(files, store).latestCheckpoint();
    expect(latest.ok && latest.value.checkpoint.size).toBe(300n);
    expect((await trustedIn(store))?.size).toBe(300n);
  });

  it("refuses a log that rewrote the history it trusted, and keeps trusting the old checkpoint", async () => {
    const forked = await checkpointOf(entriesFor(5, "forked"));
    const store = createMemoryCheckpointStore(formatCheckpoint(forked));
    const { files } = await servedLog(entriesFor(10));
    expect(await trustingClient(files, store).latestCheckpoint()).toEqual({
      ok: false,
      error: "log is inconsistent with the trusted checkpoint of size 5: calculated old root does not match expected old root",
    });
    expect(await trustedIn(store)).toEqual(forked);
  });

  it("accepts an out-of-date checkpoint from a cache without moving its trust back", async () => {
    const entries = entriesFor(300);
    const trusted = await checkpointOf(entries);
    const store = createMemoryCheckpointStore(formatCheckpoint(trusted));
    const latest = await trustingClient(await staleFiles(entries, 256), store).latestCheckpoint();
    expect(latest.ok && latest.value.checkpoint.size).toBe(256n);
    expect(await trustedIn(store)).toEqual(trusted);
  });

  it("refuses an out-of-date checkpoint from a different history", async () => {
    const store = createMemoryCheckpointStore(formatCheckpoint(await checkpointOf(entriesFor(300, "forked"))));
    const result = await trustingClient(await staleFiles(entriesFor(300), 256), store).latestCheckpoint();
    expect(result).toEqual({
      ok: false,
      error: "log is inconsistent with the trusted checkpoint of size 300: calculated root does not match expected root",
    });
  });

  it("refuses to make an offline proof from a log that rewrote the history it trusted", async () => {
    const store = createMemoryCheckpointStore(formatCheckpoint(await checkpointOf(entriesFor(5, "forked"))));
    const { files } = await servedLog(entriesFor(10));
    expect(await proofMakerFor(files, { trustStore: store }).make({ index: 0n })).toEqual({
      ok: false,
      error: expect.stringMatching(/^log is inconsistent with the trusted checkpoint of size 5: /),
    });
  });

  it("keeps the signed checkpoint the log served, so a rewrite comes with evidence", async () => {
    const { files } = await servedLog(entriesFor(10));
    const store = createMemoryCheckpointStore();
    await trustingClient(files, store).latestCheckpoint();
    expect(await store.load()).toBe(new TextDecoder().decode(files.get("checkpoint")));
  });

  it("keeps the served signature lines in their order, even when an unknown witness's line comes before the log's", async () => {
    const { files } = await servedLog(entriesFor(10));
    const served = new TextDecoder().decode(files.get("checkpoint"));
    const signed = await signNote({ text: noteText(served), signers: [signerFor(WITNESS_SKEY), logSigner()] });
    if (!signed.ok) throw new Error(signed.error);
    const store = createMemoryCheckpointStore();
    await trustingClient(new Map([...files, ["checkpoint", new TextEncoder().encode(signed.value)]]), store).latestCheckpoint();
    expect(await store.load()).toBe(signed.value);
  });

  it("refuses a damaged trusted checkpoint, rather than trusting nothing", async () => {
    const { files } = await servedLog(entriesFor(3));
    const result = await trustingClient(files, createMemoryCheckpointStore("not a checkpoint\n")).latestCheckpoint();
    expect(result.ok === false && result.error).toMatch(/^the trusted checkpoint is damaged: /);
  });

  it("reports a trusted checkpoint it cannot read", async () => {
    const { files } = await servedLog(entriesFor(3));
    const store = failingStore({ load: () => Promise.reject(new Error("disk unplugged")) });
    expect(await trustingClient(files, store).latestCheckpoint()).toEqual({
      ok: false,
      error: "cannot read the trusted checkpoint: disk unplugged",
    });
  });

  it("reports a trusted checkpoint it cannot save", async () => {
    const { files } = await servedLog(entriesFor(3));
    const store = failingStore({ save: () => Promise.reject(new Error("disk full")) });
    expect(await trustingClient(files, store).latestCheckpoint()).toEqual({
      ok: false,
      error: "cannot save the trusted checkpoint: disk full",
    });
  });
});

describe("verifying an entry in one step", () => {
  it("proves an entry against the latest checkpoint", async () => {
    const entries = entriesFor(300);
    const { files } = await servedLog(entries);
    const verified = await trustingClient(files, createMemoryCheckpointStore()).verifyEntry({
      entry: entries[257] ?? new Uint8Array(),
      index: 257n,
    });
    expect(verified.ok && verified.value.size).toBe(300n);
  });

  it("refuses an entry that is not at the given index", async () => {
    const { files } = await servedLog(entriesFor(10));
    const verified = await clientFor(files).verifyEntry({ entry: new TextEncoder().encode("entry 3"), index: 4n });
    expect(verified).toEqual({ ok: false, error: "the entry is not the one at index 4: calculated root does not match expected root" });
  });

  it("refuses an entry beyond the latest checkpoint", async () => {
    const entries = entriesFor(10);
    const { files } = await servedLog(entries);
    const verified = await clientFor(files).verifyEntry({ entry: new TextEncoder().encode("entry 10"), index: 10n });
    expect(verified.ok).toBe(false);
  });

  it("refuses to verify anything from a log that rewrote the history it trusted", async () => {
    const entries = entriesFor(10);
    const store = createMemoryCheckpointStore(formatCheckpoint(await checkpointOf(entriesFor(5, "forked"))));
    const { files } = await servedLog(entries);
    const verified = await trustingClient(files, store).verifyEntry({ entry: entries[0] ?? new Uint8Array(), index: 0n });
    expect(verified).toEqual({
      ok: false,
      error: "log is inconsistent with the trusted checkpoint of size 5: calculated old root does not match expected old root",
    });
  });
});

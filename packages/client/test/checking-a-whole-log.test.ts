import { encodeBundle, formatCheckpoint, noteText, parseCheckpoint, signNote, toHex } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createHttpFetcher, createLogClient } from "../src/index.js";
import { clientFor } from "./fixtures/client.js";
import { logSigner, logVerifier, SECOND_LOG_SKEY, signerFor } from "./fixtures/keys.js";
import { BASE_URL, entriesFor, fakeServer, servedLog } from "./fixtures/served-log.js";

const WHOLE_LOG_TIMEOUT_MS = 20_000;

const fileOf = (files: ReadonlyMap<string, Uint8Array>, path: string): Uint8Array => {
  const file = files.get(path);
  if (file === undefined) {
    throw new Error(`the served log has no ${path}`);
  }
  return file;
};

const replacing = (files: ReadonlyMap<string, Uint8Array>, path: string, bytes: Uint8Array): ReadonlyMap<string, Uint8Array> => {
  fileOf(files, path);
  return new Map([...files, [path, bytes]]);
};

const without = (files: ReadonlyMap<string, Uint8Array>, path: string): ReadonlyMap<string, Uint8Array> => {
  fileOf(files, path);
  return new Map([...files].filter(([candidate]) => candidate !== path));
};

const flippingFirstByte = (bytes: Uint8Array): Uint8Array => Uint8Array.from(bytes, (byte, i) => (i === 0 ? byte ^ 1 : byte));

const resignedWithRoot = async (files: ReadonlyMap<string, Uint8Array>, rootHash: Uint8Array): Promise<ReadonlyMap<string, Uint8Array>> => {
  const parsed = parseCheckpoint(noteText(new TextDecoder().decode(fileOf(files, "checkpoint"))));
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const signed = await signNote({ text: formatCheckpoint({ ...parsed.value, rootHash }), signers: [logSigner()] });
  if (!signed.ok) {
    throw new Error(signed.error);
  }
  return replacing(files, "checkpoint", new TextEncoder().encode(signed.value));
};

describe("checking a whole log", () => {
  it.each([0, 1, 255, 256, 257, 600])(
    "confirms every tile and entry bundle of a log of %i entries against its checkpoint",
    async (count) => {
      const { files } = await servedLog(entriesFor(count));
      const checked = await clientFor(files).checkLog();
      expect(checked.ok && checked.value.size).toBe(BigInt(count));
    },
    WHOLE_LOG_TIMEOUT_MS,
  );

  it(
    "confirms a log whose level-1 tile has just filled, without asking for that level's old partial tile",
    async () => {
      const { files } = await servedLog(entriesFor(65_537), { pushback: { maxOutstanding: 70_000 } });
      const server = fakeServer(files);
      const client = createLogClient({ fetcher: createHttpFetcher({ baseUrl: BASE_URL, fetch: server.fetch }), logVerifier: logVerifier() });
      const checked = await client.checkLog();
      expect(checked.ok && checked.value.size).toBe(65_537n);
      expect(server.requested().filter((url) => url.includes("tile/1/000.p/"))).toEqual([]);
    },
    60_000,
  );

  it("finds an entry the log altered", async () => {
    const entries = entriesFor(5);
    const { files } = await servedLog(entries);
    const altered = encodeBundle([...entries.slice(0, 2), new TextEncoder().encode("forged"), ...entries.slice(3)]);
    expect(await clientFor(replacing(files, "tile/entries/000.p/5", altered)).checkLog()).toEqual({
      ok: false,
      error: "tile tile/0/000.p/5 does not match entry bundle tile/entries/000.p/5",
    });
  });

  it("finds a full hash tile the log altered", async () => {
    const { files } = await servedLog(entriesFor(600));
    const tampered = replacing(files, "tile/0/001", flippingFirstByte(fileOf(files, "tile/0/001")));
    expect(await clientFor(tampered).checkLog()).toEqual({
      ok: false,
      error: "tile tile/0/001 does not match entry bundle tile/entries/001",
    });
  }, WHOLE_LOG_TIMEOUT_MS);

  it("finds a partial hash tile the log altered", async () => {
    const { files } = await servedLog(entriesFor(600));
    const tampered = replacing(files, "tile/0/002.p/88", flippingFirstByte(fileOf(files, "tile/0/002.p/88")));
    expect(await clientFor(tampered).checkLog()).toEqual({
      ok: false,
      error: "tile tile/0/002.p/88 does not match entry bundle tile/entries/002.p/88",
    });
  }, WHOLE_LOG_TIMEOUT_MS);

  it("finds a higher tile the log altered", async () => {
    const { files } = await servedLog(entriesFor(600));
    const tampered = replacing(files, "tile/1/000.p/2", flippingFirstByte(fileOf(files, "tile/1/000.p/2")));
    expect(await clientFor(tampered).checkLog()).toEqual({
      ok: false,
      error: "tile tile/1/000.p/2 does not match the tiles below it",
    });
  }, WHOLE_LOG_TIMEOUT_MS);

  it("reports a missing entry bundle", async () => {
    const { files } = await servedLog(entriesFor(600));
    expect(await clientFor(without(files, "tile/entries/001")).checkLog()).toEqual({
      ok: false,
      error: "missing entry bundle tile/entries/001",
    });
  }, WHOLE_LOG_TIMEOUT_MS);

  it("reports a missing tile", async () => {
    const { files } = await servedLog(entriesFor(600));
    expect(await clientFor(without(files, "tile/0/001")).checkLog()).toEqual({
      ok: false,
      error: "missing tile tile/0/001",
    });
  }, WHOLE_LOG_TIMEOUT_MS);

  it("reports an entry bundle that holds the wrong number of entries", async () => {
    const entries = entriesFor(5);
    const { files } = await servedLog(entries);
    expect(await clientFor(replacing(files, "tile/entries/000.p/5", encodeBundle(entries.slice(0, 4)))).checkLog()).toEqual({
      ok: false,
      error: "entry bundle tile/entries/000.p/5 holds 4 entries, want 5",
    });
  });

  it("reports entries that don't give the root the checkpoint is signed with", async () => {
    const { files } = await servedLog(entriesFor(5));
    const forged = new Uint8Array(32);
    const checked = await clientFor(await resignedWithRoot(files, forged)).checkLog();
    expect(checked).toEqual({
      ok: false,
      error: expect.stringMatching(new RegExp(`^the entries give root [0-9a-f]{64}, but the checkpoint is signed with root ${toHex(forged)}$`)),
    });
  });

  it("refuses a checkpoint the log key didn't sign, before reading any tile", async () => {
    const { files } = await servedLog(entriesFor(5));
    const other = await signNote({ text: noteText(new TextDecoder().decode(fileOf(files, "checkpoint"))), signers: [signerFor(SECOND_LOG_SKEY)] });
    if (!other.ok) {
      throw new Error(other.error);
    }
    const checked = await clientFor(replacing(files, "checkpoint", new TextEncoder().encode(other.value)), { logVerifier: logVerifier() }).checkLog();
    expect(checked.ok).toBe(false);
  });
});

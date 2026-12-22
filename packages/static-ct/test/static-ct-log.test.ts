import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppender, createMemoryDriver, EntryTooLargeError, type LogDriver } from "@tessellog/appender";
import {
  createRFC6962Signer,
  openNote,
  p256PublicKeyInfo,
  parseRFC6962VerifierKey,
  rfc6962VerifierKey,
  rootHash,
} from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";
import { describe, expect, it } from "vitest";
import {
  decodeTileLeaves,
  encodeCtSubmission,
  encodeTileLeaf,
  merkleTreeLeafHash,
  staticCtEntriesPath,
  staticCtLayout,
  type CtEntry,
} from "../src/index.js";
import { CERTIFICATE_ENTRY, PRECERTIFICATE_ENTRY } from "./fixtures.js";

const LOG_NAME = "ct.example/2026h2";
const PRIVATE_KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 7);

const ctSigner = () => {
  const signer = createRFC6962Signer({ name: LOG_NAME, privateKey: PRIVATE_KEY });
  if (!signer.ok) {
    throw new Error(signer.error);
  }
  return signer.value;
};

const ctAppender = (driver: LogDriver = createMemoryDriver({ entriesPath: staticCtEntriesPath })) =>
  createAppender({
    driver,
    signer: ctSigner(),
    layout: staticCtLayout,
    batching: { maxSize: 256, maxAge: 0 },
    antispam: { inMemoryEntries: 100 },
  });

const withCtAppender = async (test: (appender: ReturnType<typeof ctAppender>) => Promise<void>): Promise<void> => {
  const appender = ctAppender();
  try {
    await test(appender);
  } finally {
    await appender.shutdown();
  }
};

const withTempDir = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-static-ct-"));
  try {
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

const STATIC_CT_LIMIT_BYTES = 256 * 1024;

const submissionOfLength = (length: number): Uint8Array => {
  const overhead = encodeCtSubmission({ ...CERTIFICATE_ENTRY, certificate: new Uint8Array() }).length;
  return encodeCtSubmission({ ...CERTIFICATE_ENTRY, certificate: new Uint8Array(length - overhead) });
};

const certificateOf = (text: string): CtEntry => ({ ...CERTIFICATE_ENTRY, certificate: new TextEncoder().encode(text) });

describe("running a static-CT log", () => {
  it("writes data tiles of TileLeaves carrying each entry's index", async () => {
    const driver = createMemoryDriver({ entriesPath: staticCtEntriesPath });
    const appender = ctAppender(driver);
    const entries = [CERTIFICATE_ENTRY, PRECERTIFICATE_ENTRY, certificateOf("third")];
    await Promise.all(entries.map((entry) => appender.add(encodeCtSubmission(entry))));
    await appender.shutdown();
    const bundle = await driver.readEntryBundle({ index: 0n, width: 3 });
    expect(bundle && decodeTileLeaves(bundle)).toEqual({
      ok: true,
      value: entries.map((entry, i) => ({ entry, index: BigInt(i) })),
    });
  });

  it("appends to a partially filled data tile across integrations", async () => {
    const driver = createMemoryDriver({ entriesPath: staticCtEntriesPath });
    const appender = createAppender({ driver, signer: ctSigner(), layout: staticCtLayout, batching: { maxSize: 1 } });
    await appender.add(encodeCtSubmission(CERTIFICATE_ENTRY));
    await appender.add(encodeCtSubmission(PRECERTIFICATE_ENTRY));
    await appender.shutdown();
    const bundle = await driver.readEntryBundle({ index: 0n, width: 2 });
    expect(bundle && decodeTileLeaves(bundle)).toEqual({
      ok: true,
      value: [
        { entry: CERTIFICATE_ENTRY, index: 0n },
        { entry: PRECERTIFICATE_ENTRY, index: 1n },
      ],
    });
  });

  it("builds the tree from RFC 6962 MerkleTreeLeaf hashes", async () => {
    const driver = createMemoryDriver({ entriesPath: staticCtEntriesPath });
    const appender = ctAppender(driver);
    const entries = [CERTIFICATE_ENTRY, PRECERTIFICATE_ENTRY];
    await Promise.all(entries.map((entry) => appender.add(encodeCtSubmission(entry))));
    await appender.shutdown();
    expect((await driver.readTreeState()).rootHash).toEqual(
      rootHash(entries.map((entry, i) => merkleTreeLeafHash(entry, BigInt(i)))),
    );
  });

  it("publishes a checkpoint with an RFC 6962 tree-head signature", async () => {
    const driver = createMemoryDriver({ entriesPath: staticCtEntriesPath });
    const appender = ctAppender(driver);
    await appender.add(encodeCtSubmission(CERTIFICATE_ENTRY));
    await appender.shutdown();
    const vkey = rfc6962VerifierKey({ logUrl: LOG_NAME, publicKey: p256PublicKeyInfo(PRIVATE_KEY) });
    const verifier = vkey.ok ? parseRFC6962VerifierKey(vkey.value) : vkey;
    const message = await driver.readCheckpoint();
    const opened = verifier.ok && message && (await openNote({ message, verifiers: [verifier.value] }));
    expect(opened && opened.ok).toBe(true);
  });

  it("accepts a submission of exactly 256 KiB, beyond the tlog-tiles limit", () =>
    withCtAppender(async (appender) => {
      const largest = submissionOfLength(STATIC_CT_LIMIT_BYTES);
      expect(largest.length).toBe(262_144);
      expect((await appender.add(largest)).index).toBe(0n);
    }));

  it("rejects a submission one byte beyond 256 KiB", () =>
    withCtAppender(async (appender) => {
      const tooLarge = submissionOfLength(STATIC_CT_LIMIT_BYTES + 1);
      expect(tooLarge.length).toBe(262_145);
      await expect(appender.add(tooLarge)).rejects.toBeInstanceOf(EntryTooLargeError);
      await expect(appender.add(tooLarge)).rejects.toThrow("entry of 262145 bytes exceeds the 262144-byte limit");
    }));

  it("rejects submissions that are not a TileLeaf", () =>
    withCtAppender(async (appender) => {
      await expect(appender.add(Uint8Array.of(1, 2, 3))).rejects.toThrow(/invalid static-CT submission/);
    }));

  it("rejects a submission holding more than one TileLeaf", () =>
    withCtAppender(async (appender) => {
      const two = new Uint8Array(
        Buffer.concat([encodeCtSubmission(CERTIFICATE_ENTRY), encodeCtSubmission(PRECERTIFICATE_ENTRY)]),
      );
      await expect(appender.add(two)).rejects.toThrow("invalid static-CT submission: expected exactly one TileLeaf");
    }));

  it("treats a resubmitted certificate as a duplicate even with a new timestamp", () =>
    withCtAppender(async (appender) => {
      const first = await appender.add(encodeCtSubmission(CERTIFICATE_ENTRY));
      const again = await appender.add(encodeCtSubmission({ ...CERTIFICATE_ENTRY, timestamp: 1n }));
      expect(again).toEqual({ index: first.index, isDup: true });
    }));
});

describe("storing a static-CT log on disk", () => {
  it("writes entry bundles under tile/data", () =>
    withTempDir(async (root) => {
      const driver = await openPosixDriver({ root, entriesPath: staticCtEntriesPath });
      const appender = ctAppender(driver);
      await appender.add(encodeCtSubmission(CERTIFICATE_ENTRY));
      await appender.shutdown();
      await driver.close();
      const bundle = new Uint8Array(await readFile(join(root, "tile/data/000.p/1")));
      expect(decodeTileLeaves(bundle)).toEqual({ ok: true, value: [{ entry: CERTIFICATE_ENTRY, index: 0n }] });
    }));
});

describe("decoding static-CT bundles for the appender", () => {
  it("rejects a bundle whose TileLeaves carry the wrong indices", () => {
    const bundle = encodeCtSubmission(CERTIFICATE_ENTRY);
    expect(staticCtLayout.decodeBundle(bundle, 256n)).toEqual({
      ok: false,
      error: "TileLeaf 0 carries leaf index 0, want 256",
    });
  });

  it("names the first TileLeaf whose index is out of place", () => {
    const bundle = new Uint8Array(
      Buffer.concat([encodeTileLeaf(CERTIFICATE_ENTRY, 256n), encodeTileLeaf(CERTIFICATE_ENTRY, 256n)]),
    );
    expect(staticCtLayout.decodeBundle(bundle, 256n)).toEqual({
      ok: false,
      error: "TileLeaf 1 carries leaf index 256, want 257",
    });
  });
});

describe("using the static-CT layout directly", () => {
  it.each([
    ["bytes that are not a TileLeaf", Uint8Array.of(1, 2, 3)],
    [
      "two TileLeaves",
      new Uint8Array(Buffer.concat([encodeCtSubmission(CERTIFICATE_ENTRY), encodeCtSubmission(CERTIFICATE_ENTRY)])),
    ],
  ])("refuses to hash %s", (_, submission) => {
    expect(() => staticCtLayout.leafHash(submission, 0n)).toThrow("invalid static-CT submission");
  });

  it("passes on a bundle that does not decode", () => {
    expect(staticCtLayout.decodeBundle(Uint8Array.of(1), 0n)).toEqual({ ok: false, error: "MalformedTileLeaf: truncated TileLeaf at offset 0" });
  });
});

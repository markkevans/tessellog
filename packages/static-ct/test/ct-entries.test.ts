import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ctIdentity, decodeTileLeaves, encodeCtSubmission, encodeTileLeaf, merkleTreeLeafHash, staticCtLayout, type CtEntry } from "../src/index.js";
import { CERTIFICATE_ENTRY, PRECERTIFICATE_ENTRY } from "./fixtures.js";

const base64 = z.string().transform((text) => Uint8Array.from(Buffer.from(text, "base64")));

const Vectors = z.array(
  z.object({
    name: z.enum(["certificate", "precertificate"]),
    index: z.number().int().nonnegative().transform(BigInt),
    leafData: base64,
    leafHash: base64,
    identity: base64,
  }),
);

const vectors = Vectors.parse(
  JSON.parse(readFileSync(new URL("./vectors/ctonly.json", import.meta.url), "utf8")),
).map((vector) => ({
  ...vector,
  entry: vector.name === "certificate" ? CERTIFICATE_ENTRY : PRECERTIFICATE_ENTRY,
}));

describe("encoding static-CT entries exactly as Go ctonly does", () => {
  it.each(vectors)("encodes a $name TileLeaf at index $index", ({ entry, index, leafData }) => {
    expect(encodeTileLeaf(entry, index)).toEqual(leafData);
  });

  it.each(vectors)("hashes the $name MerkleTreeLeaf at index $index", ({ entry, index, leafHash }) => {
    expect(merkleTreeLeafHash(entry, index)).toEqual(leafHash);
  });

  it.each(vectors)("derives the $name antispam identity", ({ entry, identity }) => {
    expect(ctIdentity(entry)).toEqual(identity);
  });

  it("refuses leaf indices that do not fit in 40 bits", () => {
    expect(() => encodeTileLeaf(CERTIFICATE_ENTRY, 2n ** 40n)).toThrow(new RangeError("leaf index 1099511627776 does not fit in 40 bits"));
    expect(() => encodeTileLeaf(CERTIFICATE_ENTRY, -1n)).toThrow(new RangeError("leaf index -1 does not fit in 40 bits"));
  });
});

const aPrecert = (overrides: Partial<Extract<CtEntry, { readonly isPrecert: true }>>): CtEntry => ({
  timestamp: PRECERTIFICATE_ENTRY.timestamp,
  certificate: PRECERTIFICATE_ENTRY.certificate,
  fingerprintsChain: PRECERTIFICATE_ENTRY.fingerprintsChain,
  precertificate: new TextEncoder().encode("precertificate der bytes"),
  issuerKeyHash: new Uint8Array(32).fill(0xcc),
  ...overrides,
  isPrecert: true,
});

describe("refusing fields that don't fit the encoding, rather than wrapping them", () => {
  it.each([-1n, 2n ** 64n])("refuses the timestamp %s", (timestamp) => {
    expect(() => merkleTreeLeafHash({ ...CERTIFICATE_ENTRY, timestamp }, 0n)).toThrow(new RangeError(`timestamp ${timestamp} does not fit in 64 bits`));
  });

  it("refuses an issuer key hash that isn't 32 bytes", () => {
    expect(() => encodeTileLeaf(aPrecert({ issuerKeyHash: new Uint8Array(31) }), 0n)).toThrow(
      new RangeError("issuer key hash must be 32 bytes, not 31"),
    );
  });

  it("refuses a certificate too long for its 3-byte length", () => {
    expect(() => encodeTileLeaf({ ...CERTIFICATE_ENTRY, certificate: new Uint8Array(2 ** 24) }, 0n)).toThrow(
      new RangeError("certificate of 16777216 bytes does not fit a 3-byte length"),
    );
  });

  it("refuses a precertificate too long for its 3-byte length", () => {
    expect(() => encodeTileLeaf(aPrecert({ precertificate: new Uint8Array(2 ** 24) }), 0n)).toThrow(
      new RangeError("precertificate of 16777216 bytes does not fit a 3-byte length"),
    );
  });

  it("refuses a fingerprint chain too long for its 2-byte length", () => {
    const fingerprintsChain = Array.from({ length: 2048 }, () => new Uint8Array(32));
    expect(() => encodeTileLeaf({ ...CERTIFICATE_ENTRY, fingerprintsChain }, 0n)).toThrow(
      new RangeError("fingerprint chain of 65536 bytes does not fit a 2-byte length"),
    );
  });

  it("encodes the largest values that fit", () => {
    const fingerprintsChain = Array.from({ length: 2047 }, () => new Uint8Array(32));
    expect(decodeTileLeaves(encodeTileLeaf({ ...CERTIFICATE_ENTRY, timestamp: 2n ** 64n - 1n, fingerprintsChain }, 0n))).toMatchObject({
      ok: true,
      value: [{ entry: { timestamp: 2n ** 64n - 1n, fingerprintsChain } }],
    });
  });
});

describe("refusing empty certificates at add, which RFC 6962 defines as 1 to 2^24-1 bytes", () => {
  it.each<[string, CtEntry, string]>([
    ["an empty certificate", { ...CERTIFICATE_ENTRY, certificate: new Uint8Array() }, "invalid static-CT submission: empty certificate"],
    ["an empty precertificate's TBSCertificate", aPrecert({ certificate: new Uint8Array() }), "invalid static-CT submission: empty certificate"],
    ["an empty precertificate", aPrecert({ precertificate: new Uint8Array() }), "invalid static-CT submission: empty precertificate"],
  ])("refuses %s", (_, entry, error) => {
    expect(staticCtLayout.validateEntry?.(encodeCtSubmission(entry))).toBe(error);
  });

  it("accepts a one-byte certificate", () => {
    expect(staticCtLayout.validateEntry?.(encodeCtSubmission(aPrecert({ certificate: Uint8Array.of(1), precertificate: Uint8Array.of(2) })))).toBeUndefined();
  });
});

describe("decoding static-CT data tiles", () => {
  it("recovers entries and their indices from concatenated TileLeaves", () => {
    const bundle = Buffer.concat([encodeTileLeaf(CERTIFICATE_ENTRY, 300n), encodeTileLeaf(PRECERTIFICATE_ENTRY, 301n)]);
    expect(decodeTileLeaves(new Uint8Array(bundle))).toEqual({
      ok: true,
      value: [
        { entry: CERTIFICATE_ENTRY, index: 300n },
        { entry: PRECERTIFICATE_ENTRY, index: 301n },
      ],
    });
  });

  it.each(vectors)("rejects a truncated $name TileLeaf", ({ leafData }) => {
    expect(decodeTileLeaves(leafData.slice(0, -1))).toEqual({
      ok: false,
      error: expect.stringMatching(/^MalformedTileLeaf: truncated TileLeaf at offset \d+$/),
    });
  });
});

describe("rejecting malformed TileLeaves", () => {
  const ENTRY_TYPE_OFFSET = 9;
  const EXTENSION_TYPE_OFFSET = 8 + 2 + 3 + CERTIFICATE_ENTRY.certificate.length + 2;

  const altered = (offset: number, value: number): Uint8Array =>
    Uint8Array.from(encodeTileLeaf(CERTIFICATE_ENTRY, 0n), (byte, i) => (i === offset ? value : byte));

  it("rejects an unknown entry type", () => {
    expect(decodeTileLeaves(altered(ENTRY_TYPE_OFFSET, 2))).toEqual({
      ok: false,
      error: "MalformedTileLeaf: unknown TileLeaf entry type 2",
    });
  });

  it("rejects extensions other than a single leaf_index", () => {
    expect(decodeTileLeaves(altered(EXTENSION_TYPE_OFFSET, 1))).toEqual({
      ok: false,
      error: "MalformedTileLeaf: TileLeaf extensions must hold exactly a leaf_index",
    });
  });

  it("rejects a leaf_index that is longer than 40 bits", () => {
    const leaf = encodeTileLeaf(CERTIFICATE_ENTRY, 0n);
    const extensions = EXTENSION_TYPE_OFFSET - 2;
    const sixByteIndex = Uint8Array.of(0x00, 0x09, 0x00, 0x00, 0x06, 0, 0, 0, 0, 0, 0);
    const widened = Uint8Array.of(...leaf.subarray(0, extensions), ...sixByteIndex, ...leaf.subarray(extensions + 10));
    expect(decodeTileLeaves(widened)).toEqual({
      ok: false,
      error: "MalformedTileLeaf: TileLeaf extensions must hold exactly a leaf_index",
    });
  });

  it("rejects a fingerprint chain that is not whole SHA-256 hashes", () => {
    const leaf = encodeTileLeaf({ ...CERTIFICATE_ENTRY, fingerprintsChain: [new Uint8Array(31)] }, 0n);
    expect(decodeTileLeaves(leaf)).toEqual({
      ok: false,
      error: "MalformedTileLeaf: TileLeaf fingerprint chain must hold whole SHA-256 hashes",
    });
  });
});

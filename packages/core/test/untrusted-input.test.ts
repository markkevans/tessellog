import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decodeBase64,
  decodeBundle,
  encodeBase64,
  encodeBundle,
  formatCheckpoint,
  leafHash,
  openCheckpoint,
  openNote,
  parseCheckpoint,
  parseCosignerVerifierKey,
  parsePolicy,
  parseRFC6962VerifierKey,
  parseSignerKey,
  parseVerifierKey,
  signNote,
} from "../src/index.js";
import { formatTlogProof, parseTlogProof, verifyTlogProof } from "../src/experimental.js";
import { splitLengthPrefixed } from "../src/internal.js";
import { PETER_SKEY, PETER_VKEY, signerFor, verifierFor, WITNESS_VKEY } from "./fixtures/keys.js";
import { unwrap } from "./fixtures/unwrap.js";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const isResult = (value: unknown): boolean => typeof value === "object" && value !== null && "ok" in value;

const CHECKPOINT_TEXT = formatCheckpoint({ origin: "PeterNeumann", size: 5n, rootHash: new Uint8Array(32).fill(7), extensions: [] });
const SIGNED_CHECKPOINT = encode(unwrap(await signNote({ text: CHECKPOINT_TEXT, signers: [signerFor(PETER_SKEY)] })));
const POLICY_TEXT = `witness W ${WITNESS_VKEY} https://w.example/\nquorum W\n`;
const TLOG_PROOF = formatTlogProof({ index: 3n, proof: [new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)], checkpoint: SIGNED_CHECKPOINT });
const BUNDLE = encodeBundle([encode("a"), encode("bb"), new Uint8Array()]);

const damaged = (valid: Uint8Array): fc.Arbitrary<Uint8Array> =>
  fc
    .tuple(fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), { maxLength: 6 }), fc.nat({ max: valid.length }))
    .map(([edits, cut]) => {
      const edited = Uint8Array.from(valid, (byte, i) => edits.find(([at]) => at % valid.length === i)?.[1] ?? byte);
      return edited.slice(0, cut === 0 ? valid.length : cut);
    });

const bytesLike = (valid: Uint8Array): fc.Arbitrary<Uint8Array> => fc.oneof(fc.uint8Array({ maxLength: 512 }), damaged(valid));
const textLike = (valid: string): fc.Arbitrary<string> =>
  fc.oneof(fc.string({ unit: "binary", maxLength: 300 }), damaged(encode(valid)).map(decode));

describe("parsers of untrusted input never throw", () => {
  it.each<[string, () => fc.Arbitrary<string>, (input: string) => unknown]>([
    ["parseCheckpoint", () => textLike(CHECKPOINT_TEXT), parseCheckpoint],
    ["parsePolicy", () => textLike(POLICY_TEXT), parsePolicy],
    ["parseVerifierKey", () => textLike(PETER_VKEY), parseVerifierKey],
    ["parseSignerKey", () => textLike(PETER_SKEY), parseSignerKey],
    ["parseCosignerVerifierKey", () => textLike(WITNESS_VKEY), parseCosignerVerifierKey],
    ["parseRFC6962VerifierKey", () => textLike(PETER_VKEY), parseRFC6962VerifierKey],
  ])("%s returns a result for any text", async (_, input, parse) => {
    await fc.assert(fc.property(input(), (text) => isResult(parse(text))));
  });

  it.each<[string, () => fc.Arbitrary<Uint8Array>, (input: Uint8Array) => unknown]>([
    ["decodeBundle", () => bytesLike(BUNDLE), decodeBundle],
    ["parseTlogProof", () => bytesLike(TLOG_PROOF), parseTlogProof],
    ["splitLengthPrefixed with 2-byte lengths", () => bytesLike(BUNDLE), (bytes) => splitLengthPrefixed(bytes, 2)],
    ["splitLengthPrefixed with 4-byte lengths", () => bytesLike(BUNDLE), (bytes) => splitLengthPrefixed(bytes, 4)],
  ])("%s returns a result for any bytes", async (_, input, parse) => {
    await fc.assert(fc.property(input(), (bytes) => isResult(parse(bytes))));
  });

  it("decodeBase64 returns bytes or a failure for any text", async () => {
    await fc.assert(fc.property(textLike("AAEC"), (text) => {
      const decoded = decodeBase64(text);
      return decoded.ok ? decoded.value instanceof Uint8Array : decoded.error === "not canonical base64";
    }));
  });

  it("openNote returns a result for any bytes", async () => {
    await fc.assert(
      fc.asyncProperty(bytesLike(SIGNED_CHECKPOINT), async (message) => isResult(await openNote({ message, verifiers: [verifierFor(PETER_VKEY)] }))),
    );
  });

  it("openCheckpoint returns a result for any bytes", async () => {
    await fc.assert(
      fc.asyncProperty(bytesLike(SIGNED_CHECKPOINT), async (message) =>
        isResult(await openCheckpoint({ message, origin: "PeterNeumann", logVerifier: verifierFor(PETER_VKEY) })),
      ),
    );
  });

  it("verifyTlogProof gives a verdict for any bytes", async () => {
    await fc.assert(
      fc.asyncProperty(bytesLike(TLOG_PROOF), async (proof) => {
        const verdict = await verifyTlogProof({ proof, leafHash: leafHash(encode("x")), origin: "PeterNeumann", logVerifier: verifierFor(PETER_VKEY) });
        return ["verified", "incomplete", "failed"].includes(verdict.kind);
      }),
    );
  });
});

const originText = fc.stringMatching(/^[a-z0-9][a-z0-9.-]{0,30}(?:\/[a-z0-9-]{1,10}){0,2}$/);

describe("formatted values parse back to themselves", () => {
  it("checkpoints", async () => {
    await fc.assert(
      fc.property(originText, fc.bigInt({ min: 0n, max: 2n ** 64n - 1n }), fc.uint8Array({ minLength: 32, maxLength: 32 }), (origin, size, rootHash) => {
        const parsed = parseCheckpoint(formatCheckpoint({ origin, size, rootHash, extensions: [] }));
        expect(parsed).toEqual({ ok: true, value: { origin, size, rootHash, extensions: [] } });
      }),
    );
  });

  it("entry bundles", async () => {
    await fc.assert(
      fc.property(fc.array(fc.uint8Array({ maxLength: 300 }), { maxLength: 256 }), (entries) => {
        expect(decodeBundle(encodeBundle(entries))).toEqual({ ok: true, value: entries });
      }),
    );
  });

  it("tlog proofs", async () => {
    const hash = fc.uint8Array({ minLength: 32, maxLength: 32 });
    const checkpoint = fc.uint8Array({ minLength: 1, maxLength: 200 }).map((bytes) => bytes.map((byte) => (byte === 0x0d ? 0x20 : byte)));
    await fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 2n ** 63n - 1n }), fc.array(hash, { maxLength: 63 }), checkpoint, (index, proof, cp) => {
        expect(parseTlogProof(formatTlogProof({ index, proof, checkpoint: cp }))).toEqual({ ok: true, value: { index, proof, checkpoint: cp } });
      }),
    );
  });

  it("base64", async () => {
    await fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
        expect(decodeBase64(encodeBase64(bytes))).toEqual({ ok: true, value: bytes });
      }),
    );
  });
});

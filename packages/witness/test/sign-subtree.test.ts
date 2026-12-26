import { decodeBase64, equalBytes, parseSubtreeVerifierKey, signNote, type NoteSigner } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createMemoryWitnessStore, createWitness, type Witness } from "../src/index.js";
import {
  logSigner,
  logVerifier,
  mldsaWitness,
  mldsaWitnessKeys,
  ORIGIN,
  signSubtreeBody,
  subtreeHashOf,
  witnessCosigner,
  type SubtreeRequest,
} from "./fixtures/log.js";

const URL_BASE = "https://witness.example/submit";
const HASH_32_BYTES = Buffer.alloc(32).toString("base64");

const newWitness = (cosigners = [witnessCosigner(), mldsaWitness()]): Witness =>
  createWitness({
    cosigners,
    logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
    store: createMemoryWitnessStore(),
  });

const ask = (body: string, witness = newWitness(), method = "POST") =>
  witness.handle(new Request(`${URL_BASE}/sign-subtree`, { method, body: method === "POST" ? body : null }));

const askFor = async (request: SubtreeRequest, witness = newWitness()) => ask(await signSubtreeBody(request), witness);

const expectRefusal = async (response: Response, status: number, error: string): Promise<void> => {
  expect({ status: response.status, body: await response.text() }).toEqual({ status, body: error });
};

const subtreeVerifier = () => {
  const parsed = parseSubtreeVerifierKey(mldsaWitnessKeys().verifierKey);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

const signedFor = async (response: Response, start: number, end: number): Promise<boolean> => {
  const body = await response.text();
  const signature = body.endsWith("\n") ? decodeBase64(body.slice(0, -1)) : undefined;
  return (
    signature !== undefined &&
    subtreeVerifier().verifySubtree({ origin: ORIGIN, start: BigInt(start), end: BigInt(end), hash: subtreeHashOf(start, end) }, signature)
  );
};

describe("signing subtrees (tlog-witness sign-subtree)", () => {
  it.each([
    [8, 13, 14],
    [0, 14, 14],
    [4, 8, 14],
    [0, 1, 1],
    [256, 300, 300],
  ])("signs [%i, %i) of a checkpoint of size %i that it cosigned", async (start, end, size) => {
    const response = await askFor({ start, end, size });
    expect(response.status).toBe(200);
    expect(await signedFor(response, start, end)).toBe(true);
  });

  it("does not need to have seen the log's checkpoints through add-checkpoint", async () => {
    const witness = newWitness();
    expect((await askFor({ start: 8, end: 13, size: 14 }, witness)).status).toBe(200);
    expect((await askFor({ start: 0, end: 4, size: 5 }, witness)).status).toBe(200);
  });
});

describe("refusing to sign subtrees (tlog-witness sign-subtree)", () => {
  it.each([
    ["a leading zero in the start", "subtree 08 13"],
    ["a missing end", "subtree 8"],
    ["a negative start", "subtree -8 13"],
    ["the wrong keyword", "tree 8 13"],
    ["an extra space", "subtree 8  13"],
  ])("rejects a range line with %s as a bad request", async (_name, line) => {
    const body = (await signSubtreeBody({ start: 8, end: 13, size: 14 })).replace("subtree 8 13", line);
    await expectRefusal(await ask(body), 400, "malformed subtree request");
  });

  it.each([
    ["a subtree hash of 31 bytes", (body: string) => body.replace(/^(subtree 8 13\n)[^\n]+/, `$1${Buffer.alloc(31).toString("base64")}`)],
    ["a proof line that is not base64", (body: string) => body.replace(/^(subtree 8 13\n[^\n]+\n)[^\n]+/, "$1not base64!")],
    ["no blank line before the checkpoint", () => "subtree 8 13\n"],
  ])("rejects %s as a bad request", async (_name, change) => {
    await expectRefusal(await ask(change(await signSubtreeBody({ start: 8, end: 13, size: 14 }))), 400, "malformed subtree request");
  });

  it("rejects bytes that are not UTF-8 as a bad request", async () => {
    const body = Uint8Array.of(...new TextEncoder().encode("subtree 8 13\n"), 0xff, 0x0a, 0x0a);
    const response = await newWitness().handle(new Request(`${URL_BASE}/sign-subtree`, { method: "POST", body }));
    await expectRefusal(response, 400, "malformed subtree request");
  });

  it("rejects more than 63 proof lines as a bad request", async () => {
    const response = await askFor({ start: 8, end: 13, size: 14, proof: Array.from({ length: 64 }, () => HASH_32_BYTES) });
    await expectRefusal(response, 400, "malformed subtree request");
  });

  it("judges 63 well-formed proof lines by the proof itself", async () => {
    const response = await askFor({ start: 8, end: 13, size: 14, proof: Array.from({ length: 63 }, () => HASH_32_BYTES) });
    expect(response.status).toBe(422);
  });

  it.each([
    ["an invalid subtree", { start: 2, end: 6, size: 14, hash: subtreeHashOf(2, 6), proof: [] }, "[2, 6) is not a valid subtree"],
    ["a subtree beyond the checkpoint", { start: 8, end: 16, size: 14, hash: subtreeHashOf(8, 16), proof: [] }, "subtree [8, 16) is outside a tree of 14"],
    ["an empty subtree", { start: 8, end: 8, size: 14, proof: [] }, "an empty subtree can't be signed"],
  ])("rejects %s as a bad request", async (_name, request, error) => {
    await expectRefusal(await askFor(request), 400, error);
  });

  it("rejects a checkpoint with more than one signature as a bad request", async () => {
    const response = await askFor({ start: 8, end: 13, size: 14, signers: [mldsaWitness(), logSigner()] });
    await expectRefusal(response, 400, "the checkpoint must carry exactly one signature, the witness's");
  });

  it("rejects two signatures, neither of them its own, as a bad request", async () => {
    const response = await askFor({ start: 8, end: 13, size: 14, signers: [logSigner(), witnessCosigner()] });
    await expectRefusal(response, 400, "the checkpoint must carry exactly one signature, the witness's");
  });

  it("rejects a note its key signed that is not a checkpoint as a bad request", async () => {
    const verifier = { name: "witness.example/any", keyId: 1, verify: async (message: Uint8Array, signature: Uint8Array) => equalBytes(message, signature) };
    const anything: NoteSigner = { ...verifier, sign: async (message) => message, verifier, signSubtree: async () => new Uint8Array(1) };
    const note = await signNote({ text: "not a checkpoint\n", signers: [anything] });
    if (!note.ok) {
      throw new Error(note.error);
    }
    const body = `subtree 0 1\n${HASH_32_BYTES}\n\n${note.value}`;
    const response = await ask(body, newWitness([anything]));
    expect(response.status).toBe(400);
  });

  it("rejects a checkpoint that is not a note as a bad request", async () => {
    const body = (await signSubtreeBody({ start: 8, end: 13, size: 14 })).replace(/\n\n— [^\n]+\n$/, "\n");
    await expectRefusal(await ask(body), 400, "malformed note");
  });

  it("refuses a checkpoint signed only by the log", async () => {
    await expectRefusal(await askFor({ start: 8, end: 13, size: 14, signers: [logSigner()] }), 403, "note has no verifiable signatures");
  });

  it("refuses a checkpoint cosigned by its Ed25519 key, which can't sign subtrees", async () => {
    await expectRefusal(await askFor({ start: 8, end: 13, size: 14, signers: [witnessCosigner()] }), 403, "note has no verifiable signatures");
  });

  it("refuses a checkpoint whose signature from its key does not verify", async () => {
    const body = (await signSubtreeBody({ start: 8, end: 13, size: 14 })).replace(`\n${ORIGIN}\n14\n`, `\n${ORIGIN}\n15\n`);
    expect(body).toContain(`\n${ORIGIN}\n15\n`);
    await expectRefusal(await ask(body), 403, `invalid signature for key witness.example/subtrees+${mldsaWitness().keyId.toString(16).padStart(8, "0")}`);
  });

  it("does not know logs it is not configured for", async () => {
    await expectRefusal(await askFor({ start: 8, end: 13, size: 14, origin: "elsewhere.org/log" }), 404, "unknown log elsewhere.org/log");
  });

  it.each([
    ["a wrong subtree hash", { hash: subtreeHashOf(0, 5) }],
    ["a wrong proof", { proof: [HASH_32_BYTES, HASH_32_BYTES] }],
  ])("refuses %s as unprocessable", async (_name, change) => {
    const response = await askFor({ start: 8, end: 13, size: 14, ...change });
    expect(response.status).toBe(422);
  });

  it("does not offer subtree signing without an ML-DSA-44 key", async () => {
    await expectRefusal(await askFor({ start: 8, end: 13, size: 14 }, newWitness([witnessCosigner()])), 501, "this witness has no key that can sign subtrees");
  });

  it("requires POST", async () => {
    await expectRefusal(await ask("", newWitness(), "GET"), 405, "sign-subtree requires POST");
  });
});

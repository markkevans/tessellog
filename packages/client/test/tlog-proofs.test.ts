import { leafHash, parseCosignerKey, parsePolicy, parseTlogProof, verifyTlogProof, type Policy } from "@tessellog/core";
import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { describe, expect, it } from "vitest";
import { clientFor } from "./fixtures/client.js";
import { LOG_KEY_NAME, logVerifier } from "./fixtures/keys.js";
import { entriesFor, servedLog } from "./fixtures/served-log.js";

const W1_URL = "https://w1.example/submit";
const W1_SKEY = "PRIVATE+KEY+WitnessOne+73f152b1+AaA1V+rFd0kL2T2VE6eN8l3w436FpdT7Gv8oGE1lCS4H";
const W1_VKEY = "WitnessOne+3f2acfb9+BG/0vdadeZvB98cEdVaMBfkts+OT6iw8cVehe9i4nUTx";

const required = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const policy = (text: string): Policy => required(parsePolicy(text));
const W1_QUORUM = `witness W1 ${W1_VKEY}\nquorum W1`;

const entryAt = (entries: readonly Uint8Array[], index: number): Uint8Array => {
  const entry = entries[index];
  if (entry === undefined) {
    throw new Error(`no entry ${index}`);
  }
  return entry;
};

const witnessedByW1 = () => {
  const witness = createWitness({
    cosigners: [required(parseCosignerKey(W1_SKEY))],
    logs: [{ origin: LOG_KEY_NAME, verifiers: [logVerifier()] }],
    store: createMemoryWitnessStore(),
  });
  return servedLog(entriesFor(5), {
    witnessing: {
      policy: policy(`witness W1 ${W1_VKEY} ${W1_URL}\nquorum W1`),
      fetch: async (input, init) => witness.handle(new Request(String(input), init)),
    },
  });
};

describe("making tlog proofs from a live log", () => {
  it("makes a proof that verifies offline for the entry at that index", async () => {
    const { files, entries } = await servedLog(entriesFor(300));
    const proof = required(await clientFor(files).tlogProof({ index: 257n }));
    expect(
      await verifyTlogProof({
        proof,
        leafHash: leafHash(entryAt(entries, 257)),
        origin: LOG_KEY_NAME,
        logVerifier: logVerifier(),
      }),
    ).toEqual({ kind: "verified", index: 257n, checkpoint: expect.objectContaining({ size: 300n }) });
  });

  it("embeds the published checkpoint byte for byte", async () => {
    const { files } = await servedLog(entriesFor(5));
    const parsed = required(parseTlogProof(required(await clientFor(files).tlogProof({ index: 0n }))));
    expect(parsed.checkpoint).toEqual(files.get("checkpoint"));
  });

  it("carries extra data", async () => {
    const { files } = await servedLog(entriesFor(5));
    const extra = new TextEncoder().encode("release v1.2.3");
    const parsed = required(parseTlogProof(required(await clientFor(files).tlogProof({ index: 1n, extra }))));
    expect(parsed.extra).toEqual(extra);
  });

  it("keeps the witnesses' cosignatures, so the proof meets the policy offline", async () => {
    const { files, entries } = await witnessedByW1();
    const proof = required(await clientFor(files, { witnessPolicy: policy(W1_QUORUM) }).tlogProof({ index: 4n }));
    const verdict = await verifyTlogProof({
      proof,
      leafHash: leafHash(entryAt(entries, 4)),
      origin: LOG_KEY_NAME,
      logVerifier: logVerifier(),
      witnessPolicy: policy(W1_QUORUM),
    });
    expect(verdict.kind).toBe("verified");
  });

  it("refuses to make a proof from a checkpoint that does not meet the client's witness policy", async () => {
    const { files } = await servedLog(entriesFor(5));
    expect(await clientFor(files, { witnessPolicy: policy(W1_QUORUM) }).tlogProof({ index: 0n })).toEqual({
      ok: false,
      error: "checkpoint does not satisfy the witness policy: cosigned by no witnesses",
    });
  });

  it("makes several proofs against one checkpoint", async () => {
    const { files } = await servedLog(entriesFor(5));
    const proofs = required(await clientFor(files).tlogProofs({ indices: [0n, 3n] })).map((proof) => required(parseTlogProof(proof)));
    expect(proofs.map(({ index }) => index)).toEqual([0n, 3n]);
    expect(proofs[0]?.checkpoint).toEqual(proofs[1]?.checkpoint);
  });

  it("refuses the batch if any index is outside the checkpoint", async () => {
    const { files } = await servedLog(entriesFor(5));
    expect(await clientFor(files).tlogProofs({ indices: [0n, 7n] })).toEqual({
      ok: false,
      error: "index 7 is outside a checkpoint of size 5",
    });
  });

  it("reports a log with no checkpoint when asked for several proofs", async () => {
    expect(await clientFor(new Map()).tlogProofs({ indices: [0n] })).toEqual({ ok: false, error: "log has no published checkpoint" });
  });

  it("refuses an index outside the checkpoint", async () => {
    const { files } = await servedLog(entriesFor(5));
    expect(await clientFor(files).tlogProof({ index: 5n })).toEqual({
      ok: false,
      error: "index 5 is outside a checkpoint of size 5",
    });
  });

  it("reports a log with no checkpoint", async () => {
    expect(await clientFor(new Map()).tlogProof({ index: 0n })).toEqual({
      ok: false,
      error: "log has no published checkpoint",
    });
  });

  it("reports a tile it cannot read", async () => {
    const { files } = await servedLog(entriesFor(5));
    const withoutTiles = new Map([...files].filter(([path]) => !path.startsWith("tile/0/")));
    expect(await clientFor(withoutTiles).tlogProof({ index: 0n })).toEqual({
      ok: false,
      error: "missing tile tile/0/000.p/5",
    });
  });
});

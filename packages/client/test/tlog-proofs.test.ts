import { leafHash } from "@tessellog/core";
import { parseTlogProof, verifyTlogProof } from "@tessellog/core/experimental";
import { describe, expect, it } from "vitest";
import { proofMakerFor } from "./fixtures/client.js";
import { LOG_KEY_NAME, logVerifier, WITNESS_COSIGNER_VKEY } from "./fixtures/keys.js";
import { entriesFor, servedLog } from "./fixtures/served-log.js";
import { policy, required, witnessedByW1 } from "./fixtures/witnessed-log.js";


const W1_QUORUM = `witness W1 ${WITNESS_COSIGNER_VKEY}\nquorum W1`;

const entryAt = (entries: readonly Uint8Array[], index: number): Uint8Array => {
  const entry = entries[index];
  if (entry === undefined) {
    throw new Error(`no entry ${index}`);
  }
  return entry;
};


describe("making tlog proofs from a live log", () => {
  it("makes a proof that verifies offline for the entry at that index", async () => {
    const { files, entries } = await servedLog(entriesFor(300));
    const proof = required(await proofMakerFor(files).make({ index: 257n }));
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
    const parsed = required(parseTlogProof(required(await proofMakerFor(files).make({ index: 0n }))));
    expect(parsed.checkpoint).toEqual(files.get("checkpoint"));
  });

  it("carries extra data", async () => {
    const { files } = await servedLog(entriesFor(5));
    const extra = new TextEncoder().encode("release v1.2.3");
    const parsed = required(parseTlogProof(required(await proofMakerFor(files).make({ index: 1n, extra }))));
    expect(parsed.extra).toEqual(extra);
  });

  it("keeps the witnesses' cosignatures, so the proof meets the policy offline", async () => {
    const { files, entries } = await witnessedByW1();
    const proof = required(await proofMakerFor(files, { witnessPolicy: policy(W1_QUORUM) }).make({ index: 4n }));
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
    expect(await proofMakerFor(files, { witnessPolicy: policy(W1_QUORUM) }).make({ index: 0n })).toEqual({
      ok: false,
      error: "checkpoint does not satisfy the witness policy: cosigned by no witnesses",
    });
  });

  it("makes several proofs against one checkpoint", async () => {
    const { files } = await servedLog(entriesFor(5));
    const proofs = required(await proofMakerFor(files).makeAll({ indices: [0n, 3n] })).map((proof) => required(parseTlogProof(proof)));
    expect(proofs.map(({ index }) => index)).toEqual([0n, 3n]);
    expect(proofs[0]?.checkpoint).toEqual(proofs[1]?.checkpoint);
  });

  it("refuses the batch if any index is outside the checkpoint", async () => {
    const { files } = await servedLog(entriesFor(5));
    expect(await proofMakerFor(files).makeAll({ indices: [0n, 7n] })).toEqual({
      ok: false,
      error: "index 7 is outside a checkpoint of size 5",
    });
  });

  it("refuses an index equal to the checkpoint's size", async () => {
    const { files } = await servedLog(entriesFor(5));
    expect(await proofMakerFor(files).make({ index: 5n })).toEqual({
      ok: false,
      error: "index 5 is outside a checkpoint of size 5",
    });
  });

  it("reports a log with no checkpoint", async () => {
    expect(await proofMakerFor(new Map()).make({ index: 0n })).toEqual({
      ok: false,
      error: "log has no published checkpoint",
    });
  });

  it("reports a log with no checkpoint when asked for several proofs", async () => {
    expect(await proofMakerFor(new Map()).makeAll({ indices: [0n] })).toEqual({ ok: false, error: "log has no published checkpoint" });
  });

  it("reports a tile it cannot read", async () => {
    const { files } = await servedLog(entriesFor(5));
    const withoutTiles = new Map([...files].filter(([path]) => !path.startsWith("tile/0/")));
    expect(await proofMakerFor(withoutTiles).make({ index: 0n })).toEqual({
      ok: false,
      error: "missing tile tile/0/000.p/5",
    });
  });
});

import { formatCheckpoint, generateCosignerKey, generateNoteKey, leafHash, parseCosignerKey, rootHash, signerFromKey, signNote, verifierFromKey } from "@tessellog/core";
import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { describe, expect, it } from "vitest";
import { serveNode } from "../src/node.js";

const unwrap = <T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

describe("a witness served by serveNode", () => {
  it("answers 500 when its store fails, and keeps serving", async () => {
    const logKeys = unwrap(generateNoteKey({ name: "example.com/log" }));
    const cosigner = unwrap(parseCosignerKey(unwrap(generateCosignerKey({ name: "witness.example", algorithm: "ed25519" })).signerKey));
    const witness = createWitness({
      cosigners: [cosigner],
      logs: [{ origin: "example.com/log", verifiers: [verifierFromKey(logKeys.verifierKey)] }],
      store: {
        ...createMemoryWitnessStore(),
        latest: async () => {
          throw new Error("cannot read /var/lib/witness/state");
        },
      },
      onError: () => undefined,
    });
    const checkpoint = unwrap(
      await signNote({
        text: formatCheckpoint({ origin: "example.com/log", size: 1n, rootHash: rootHash([leafHash(new TextEncoder().encode("a"))]), extensions: [] }),
        signers: [signerFromKey(logKeys.signerKey)],
      }),
    );
    const server = await serveNode({ handler: witness.handle, port: 0, host: "127.0.0.1", onError: () => undefined });
    try {
      const submit = () => fetch(new URL("add-checkpoint", server.url), { method: "POST", body: `old 0\n\n${checkpoint}` });
      const first = await submit();
      const second = await submit();
      expect([first.status, await first.text(), second.status]).toEqual([500, "internal error\n", 500]);
    } finally {
      await server.close();
    }
  });
});

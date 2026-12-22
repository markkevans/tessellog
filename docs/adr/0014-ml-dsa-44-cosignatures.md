# 14. ML-DSA-44 cosignatures

- Status: accepted
- Date: 2026-12-22

## Context

ADR 7 adopted Ed25519 cosignatures (`0x04`) and deferred ML-DSA-44 (`0x06`) until it had reference vectors and wider support. That has now arrived:
- C2SP `tlog-cosignature` v1.1.0 defines ML-DSA-44 cosignatures, and `tlog-checkpoint` says they SHOULD be used for new deployments. Unlike Ed25519, ML-DSA-44 resists quantum computers and commits to the cosigner's name.
- Go's `transparency-dev/formats` (at `main`), FiloSottile's torchwood and Go's own `crypto/mldsa` implement it, and `transparency-dev/witness` can cosign with it.
- `@noble/post-quantum` (0.8.0) implements ML-DSA-44 (FIPS 204) in pure TypeScript, by the author of the `@noble` libraries we already use.

An ML-DSA-44 cosignature signs a binary `CosignedSubtree` structure:
- the label `subtree/v1\n\0`;
- the cosigner name;
- the timestamp;
- the log origin;
- the start and end of the subtree (0 and the tree size for a checkpoint);
- the root hash.

It is pure ML-DSA with an empty context. It does not cover checkpoint extension lines. In a note it is the 8-byte timestamp followed by the 2,420-byte signature, under a key ID of `SHA-256(name || "\n" || 0x06 || public key)[:4]`.

## Decision

Support ML-DSA-44 checkpoint cosignatures alongside Ed25519.

**Core**
- `parseCosignerVerifierKey` accepts `0x06` verifier keys (the 1,312-byte public key) as well as `0x04`. So `tlog-policy` witness keys, `openNote`, the client's witness policy and `verifyTlogProof` accept ML-DSA-44 witnesses unchanged.
- `parseCosignerKey` accepts Go's ML-DSA-44 signer keys, `PRIVATE+KEY+name+id+base64(0x06 || 32-byte seed)`, as well as Ed25519 keys.
- `generateCosignerKey({ name, algorithm: "ml-dsa-44" })` creates such a key pair.
- A verifier returns false, never throws, for a signature of the wrong length, a note that is not a checkpoint, or a public key noble refuses.

**Witness**
- `createWitness` cosigns with any cosigner key, so an ML-DSA-44 witness needs no other change.

**Examples**
- `keygen --mldsa` writes an ML-DSA-44 witness key pair.

**Vectors and interop**
- Go's `formats` and `crypto/mldsa` generate keys from fixed seeds and cosign checkpoints (`packages/core/test/vectors/mldsa-cosignatures`). Our keys must match Go's byte for byte, and we must verify Go's signatures.
- In CI's interop suite, Go's `formats` verifies ML-DSA-44 cosignatures made by tessellog's witness, and torchwood verifies a tlog proof that requires one. Tessera v1.0.4 does not accept `0x06` witness keys, so the suite does not use Tessera for this.

## Consequences

- New deployments can use post-quantum witnesses. Each ML-DSA-44 cosignature adds about 3.2 KB of base64 to a checkpoint.
- `@noble/post-quantum` is a new dependency of `core`, pinned to `~0.8.0`. It is pre-1.0. It is pure TypeScript, so `core` stays browser-safe. 0.8.1 was published on the day of this decision, too new for pnpm's minimum release age, so we took 0.8.0 rather than exempt it.
- ML-DSA-44 signing is randomised, so tests can't pin signature bytes. They pin key derivation, the key ID and verification of Go's signatures instead, and interop covers the other direction.
- Subtree cosignatures and the witness's `sign-subtree` endpoint are left for later. Only ML-DSA-44 supports them.
- ADR 7's note on ML-DSA-44 is superseded by this ADR.

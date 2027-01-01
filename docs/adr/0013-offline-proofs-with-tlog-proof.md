# 13. Offline proofs with C2SP tlog-proof

- Status: accepted (experimental)
- Date: 2026-12-22

## Context

A client can prove an entry is in a log, but only while it can reach the log. An auditor, a customer or a CI job often needs to check that one artefact was logged and witnessed, from a single file, with no network and no access to the log.

C2SP defines a format for this: [`tlog-proof`](https://c2sp.org/tlog-proof) (`c2sp.org/tlog-proof@v1`, also called "spicy signatures"). A proof is text:
- a header line;
- an optional `extra` line;
- an `index` line;
- the RFC 6962 inclusion proof, one base64 hash per line;
- a blank line;
- the checkpoint, exactly as the log published it, with its cosignatures.

It does not carry the entry. The verifier works out the leaf hash from data it already has.

The spec has no tagged release yet (the editor's copy at commit `09f3e519fe79`, 2026-11-11), but it is implemented in Go by `transparency-dev/formats/proof` and FiloSottile's `torchwood`, and Sigstore's `rekor-tiles` produces it. Sigsum and Sigstore have their own bundle formats, but both are tied to their own leaf and log structures. Open issue C2SP#391 proposes "inline signatures" that would wrap a message and a proof together. It would add a format without changing this one.

The spec leaves the meaning of "enough witnesses" to application policy, and defines no verdicts or exit codes.

## Decision

**Adopt `c2sp.org/tlog-proof@v1`**, pinned to commit `09f3e519fe79`. We will review the pin when the spec is tagged.

**Experimental until the spec is tagged.** Every tlog-proof API and the CLI are marked experimental in the docs, the package READMEs and the changelog. While they are experimental, they may change in a minor release to follow the spec. They become stable, and this note is removed, once C2SP tags `tlog-proof` v1.0.0 and our interop tests pass against it.

**Core (pure)**
- `formatTlogProof({ index, proof, checkpoint, extra? })` writes a proof. It omits the `extra` line when there is no extra data, as the spec requires.
- `parseTlogProof(bytes)` returns a `Result`. Parsing follows the spec and, where the spec is silent, matches `transparency-dev/formats/proof` (ADR 1):
  - a carriage return anywhere is refused;
  - the `extra` line must hold non-empty canonical base64;
  - the index has no leading zeros and must be below 2^63, as in Go;
  - every hash line is canonical base64 of exactly 32 bytes;
  - there must be a blank line followed by a non-empty checkpoint.
- `verifyTlogProof({ proof, leafHash, origin, logVerifier, witnessPolicy? })` follows the spec's steps: check the checkpoint's origin and log signature, check cosignatures against the policy, then check the inclusion proof. It takes a leaf hash, not an entry, so it works for any entry layout, including static CT.

**Verdicts**

`verifyTlogProof` returns one of three verdicts:
- **`verified`:** the log signature, the inclusion proof and the witness policy all hold.
- **`failed`:** something is proven wrong. The proof is malformed, the origin or log signature is wrong, or the inclusion proof does not lead to the checkpoint's root.
- **`incomplete`:** nothing is wrong, but the cosignatures do not satisfy the witness policy.

The inclusion proof is checked whatever the witnesses say, so a bad proof is always `failed`, never `incomplete`. Each verdict carries a message that names the failing check. This mirrors torchwood, which reports "policy not satisfied" and "inclusion did not verify" as different errors.

**Client**
- `LogClient.tlogProof({ index, extra? })` (now `createTlogProofMaker(options).make`, in `@tessellog/client/experimental`; see [ADR 18](./0018-the-public-api-and-its-subpaths.md)) reads the latest checkpoint, checks it as `latestCheckpoint` does (signature, origin, witness policy), reads the tiles it needs, and returns a proof. A personality can hand that proof to whoever added the entry.

**CLI (`examples/tlog-proof`, now `tessellog proof` in `packages/cli`)**
- `make` writes a `.tlog-proof` for an index of a log.
- `verify` checks one, given the entry file (or `--leaf-hash`), the log's verifier key and an optional `tlog-policy` file.
- `verify` exits with **0** for verified, **1** for failed, **2** for incomplete and **3** if it could not run (bad arguments, an unreadable file, an invalid key or policy). These codes are tessellog's own convention, because no standard defines any. The monitor example adopts the same codes.

**Vectors and interop**
- Parsing and formatting tests use the cases in `transparency-dev/formats/proof`'s tests, run through Go at commit `eb86d9b04f9f` (Apache-2.0, recorded in `packages/core/test/vectors/tlog-proof/README.md` and credited in NOTICE). The tagged v0.1.1 accepts much of what the spec forbids, such as non-canonical base64, so we follow the stricter `main`.
- `interop/run.sh` checks both directions: Go's `formats/proof` and torchwood's `VerifyProof` accept proofs tessellog writes, and `verifyTlogProof` accepts proofs torchwood's `FormatProof` writes against a log tessellog serves.

## Consequences

- An auditor can check that an entry was logged and witnessed with one file, one key and one policy, offline.
- A proof is only as fresh as its checkpoint. Showing that a later checkpoint extends it needs a consistency proof, and no C2SP format carries one offline. If that is ever needed, it will be a separate, clearly non-standard extension.
- Since the spec is still an editor's copy, it may change. The pin and the interop tests show when it does.
- Leaf hashing stays the caller's job. The CLI hashes an entry file as a tlog-tiles entry. Other layouts pass `--leaf-hash`.

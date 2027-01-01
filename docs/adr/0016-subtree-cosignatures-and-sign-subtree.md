# 16. Subtree cosignatures and sign-subtree

- Status: accepted
- Date: 2026-12-26
- Amended by: [ADR 18](./0018-the-public-api-and-its-subpaths.md). Subtree signing moved out of the stable types: `NoteSigner` and `NoteVerifier` lost `signSubtree` and `verifySubtree`, `createWitness` no longer answers `sign-subtree`, and `createSubtreeSigner` and `createSubtreeSigningClient` in `@tessellog/witness/experimental` replace it and `WitnessClient.signSubtree`. `tessellog witness` still serves `sign-subtree` with an ML-DSA-44 key.

## Context

A checkpoint cosignature says a witness saw a whole tree. C2SP `tlog-cosignature` v1.1.0 also defines **subtree cosignatures**: a statement that the subtree `[start, end)` of a log, with a given hash, is part of the log's one history. Only ML-DSA-44 can make them, since the signed `CosignedSubtree` structure carries `start` and `end`; the timestamp is zero.

`tlog-witness` v1.1.0 adds an optional `sign-subtree` endpoint. A client sends the subtree, its hash, a subtree consistency proof (draft-ietf-plants-merkle-tree-certs §4.4) and a checkpoint carrying exactly one signature, the witness's own cosignature. The witness checks the proof against the checkpoint it already cosigned and answers with the raw signature. tlog-mirror and Merkle Tree Certificates build on this. `transparency-dev/witness` implements it (at 1b51d1e), on `transparency-dev/formats` subtree signers.

## Decision

**Core**
- `NoteSigner` gains an optional `signSubtree`, and `NoteVerifier` an optional `verifySubtree`. ML-DSA-44 keys from `parseCosignerKey` and `parseCosignerVerifierKey` have them; Ed25519 keys don't. An ML-DSA-44 signer also carries its `verifier`.
- `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey` return types where both are required, and refuse Ed25519 keys.
- Subtree consistency proofs (`subtreeConsistencyProof`, `subtreeConsistencyProofFromTiles`, `verifySubtreeConsistency`, `isValidSubtree`) are experimental while the draft changes.

**Witness**
- `createWitness` serves `POST …/sign-subtree` when one of its cosigners can sign subtrees, and answers 501 otherwise, as Go's witness does.
- It checks in the spec's order: 400 for a malformed request or a checkpoint without exactly one signature, 403 when that signature isn't from one of its subtree-capable keys or doesn't verify, 404 for an unknown log, 400 for an invalid subtree or one beyond the checkpoint, 422 for a proof that fails, then 200.
- It refuses an empty subtree (400), as Go does. Every tree contains the empty subtree, so signing one says nothing.
- Signing needs no state. The witness's own cosignature on the checkpoint shows it already accepted that tree, so it doesn't read its store.

**Client**
- `createWitnessClient(...).signSubtree(...)` returns the signature only after `verifySubtree` accepts it, and asks nothing of a witness whose key can't sign subtrees.

**Stricter than Go** (ADR 1): the range line must use canonical decimals and the client requires the newline the spec puts after the signature. Go's parser uses `Sscanf` and its client trims the newline if present.

## Consequences

- Interop runs both ways against `transparency-dev/witness` @ 1b51d1e: its client asks our witness and `formats` verifies the result, and our client asks its witness and verifies the result.
- A witness operator who wants subtree signing needs an ML-DSA-44 key. An Ed25519 witness keeps working, and answers `sign-subtree` with 501.
- The proofs follow a draft, so a change to §4 may change the proof functions in a minor release.

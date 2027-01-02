# @tessellog/signer-aws-kms

## 0.14.0

### Patch Changes

- 3ee144c: Types that public functions take or return are now exported, so the API reference can show them: `Hashes` from core, `PeerOptions` (the options of `createWitnessClient` and `createMirrorClient`) from witness, `KmsSignerOptions` from signer-aws-kms, and `R2PutOptionsLike` from driver-cloudflare.
- Updated dependencies [695138c]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0

## 0.13.2

### Patch Changes

- @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- @tessellog/core@0.13.1

## 0.13.0

### Patch Changes

- Updated dependencies [6d0f4c2]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [0c00692]
  - @tessellog/core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0

## 0.11.0

### Minor Changes

- 3230477: `createKmsRFC6962Signer` signs static-CT checkpoints with an ECDSA P-256 key held in AWS KMS (key spec `ECC_NIST_P256`), refusing other key types, key-agreement keys and log names a verifier key would spell differently, and checking every signature KMS returns. Core exports `createRFC6962SignerFrom`, which builds an RFC 6962 signer around any function that signs the tree-head input; `createRFC6962Signer` now uses it.
- 61ae5b4: New package `@tessellog/signer-aws-kms`: `createKmsSigner` signs checkpoints with an Ed25519 key held in AWS KMS (key spec `ECC_NIST_EDWARDS25519`), so the log's private key never reaches the writer. It refuses keys of any other type and checks every signature KMS returns. Core exports `ed25519VerifierKey`, which formats a verifier key from a name and a raw Ed25519 public key.
- ffd9f46: The appender trusts the stored checkpoint only if this log's key signed it. Before, it parsed the checkpoint without checking the signature, so someone who could write the storage but didn't have the key could replace it with an unsigned checkpoint for the empty tree, or a forged one, and turn off the check that stops the log signing a different history. **Breaking:** `NoteSigner` gains an optional `verifier`, which the signers made from keys (`parseSignerKey`, `signerFromKey`, `createRFC6962Signer`, `createRFC6962SignerFrom`) and both KMS signers carry. `createAppender` takes `logVerifier`, which defaults to `signer.verifier`; a custom signer without one must pass it, and a verifier for another key is refused. A stored checkpoint that this key didn't sign stops publication with "the stored checkpoint isn't signed by this log's key".

### Patch Changes

- Updated dependencies [c3a8dcd]
- Updated dependencies [3f97686]
- Updated dependencies [0544a11]
- Updated dependencies [3230477]
- Updated dependencies [19a2bdb]
- Updated dependencies [b9d4a01]
- Updated dependencies [0544a11]
- Updated dependencies [e6bc556]
- Updated dependencies [9590c57]
- Updated dependencies [61ae5b4]
- Updated dependencies [3c5cf53]
- Updated dependencies [ffd9f46]
- Updated dependencies [ff5de09]
  - @tessellog/core@0.11.0

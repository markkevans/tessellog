---
"@tessellog/core": minor
"@tessellog/appender": minor
"@tessellog/signer-aws-kms": minor
---

The appender trusts the stored checkpoint only if this log's key signed it. Before, it parsed the checkpoint without checking the signature, so someone who could write the storage but didn't have the key could replace it with an unsigned checkpoint for the empty tree, or a forged one, and turn off the check that stops the log signing a different history. **Breaking:** `NoteSigner` gains an optional `verifier`, which the signers made from keys (`parseSignerKey`, `signerFromKey`, `createRFC6962Signer`, `createRFC6962SignerFrom`) and both KMS signers carry. `createAppender` takes `logVerifier`, which defaults to `signer.verifier`; a custom signer without one must pass it, and a verifier for another key is refused. A stored checkpoint that this key didn't sign stops publication with "the stored checkpoint isn't signed by this log's key".

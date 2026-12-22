---
"@tessellog/witness": minor
---

When the witness cannot cosign, it answers 500 with the fixed body `internal error` and passes the cause to the new `onError` option (default `console.error`). Before, the 500 body carried the internal signer error.

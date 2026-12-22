---
"@tessellog/core": patch
---

RFC 6962 tree-head verifiers return false for a signature whose DER does not parse, instead of throwing. Before, a log could make `openNote` reject with `tlv.decode: wrong tlv` by serving such a signature.

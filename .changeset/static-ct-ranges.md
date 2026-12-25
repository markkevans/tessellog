---
"@tessellog/static-ct": patch
"@tessellog/client": patch
---

`encodeTileLeaf` and `merkleTreeLeafHash` throw `RangeError` for a timestamp outside 64 bits, an issuer key hash that isn't 32 bytes, and a certificate, precertificate or fingerprint chain too long for its length prefix, instead of wrapping them. The static-CT layout refuses an empty certificate or precertificate at `add`. `proveInclusion` returns a failed result for an entry the layout can't hash, instead of rejecting.

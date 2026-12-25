---
"@tessellog/core": patch
---

`parsePolicy` refuses a second witness whose key has the same name and 32-bit key ID as another witness's, since cosignatures are matched by name and key ID and one cosigner could otherwise count for both. Two such keys can be found in seconds.

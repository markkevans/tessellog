---
"@tessellog/witness": patch
---

The witness client reports a 409 whose body is not a decimal size as a failure, instead of throwing on `banana` or retrying from a negative or empty size.

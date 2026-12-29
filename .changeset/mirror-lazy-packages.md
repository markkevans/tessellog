---
"@tessellog/witness": patch
---

The mirror works out each entry package of an upload as it reads it, and the mirror client only the packages it sends, instead of listing every package in the upload's range first. A short request against a large pending checkpoint used to cost the mirror memory in proportion to the range (about 400 MB for a billion entries), and a range of 2^40 entries failed with a 500.

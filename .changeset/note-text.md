---
"@tessellog/core": minor
"@tessellog/witness": patch
"@tessellog/client": patch
---

`noteText(note)` gives the text a signed note's signatures cover, split at the last blank line as `openNote` does. The witness client and the client's trust store use it, and the witness cosigns the text it has just verified rather than slicing the request again.

---
"@tessellog/witness": patch
---

The mirror client stops when a mirror reports a next entry beyond the checkpoint it is pushing, with `mirror NAME reported next entry N, beyond the checkpoint's SIZE entries`. It used to count any larger next entry as progress, so a faulty or hostile mirror could keep it sending requests forever.

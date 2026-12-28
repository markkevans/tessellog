---
"@tessellog/cli": patch
---

`keygen` writes the public key first and removes it if the private key can't be written, so a failed run never leaves a private key whose public half was not saved. `witness` sends the witness's background errors, such as storage it can't write, to its error output with the `error:` prefix, as `serve` and `mirror` do. Millisecond options such as `--interval-ms` and `--checkpoint-interval-ms` refuse values above 2147483647, which Node's timers would turn into 1 ms.

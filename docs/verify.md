---
title: Verify a proof
---

<script setup>
import Verifier from "./verifier/Verifier.vue";
</script>

# Verify a proof in your browser

Check an offline proof or an audit trail's evidence file here, with no software to install. The check runs in this page, in your browser. Your files and keys are not uploaded anywhere.

It does the same checks as [`tessellog proof verify`](./guides/cli.md) and [`tessellog audit`](./guides/cli.md), and gives one of four answers:
- **verified**: every signature and proof checks out;
- **failed**: something is proven wrong, such as an entry that isn't in the log or a record that was changed;
- **incomplete**: the proof holds, but the checkpoint lacks the witness cosignatures your policy asks for;
- **cannot check**: a key, policy or file couldn't be read.

You need the log's verifier key, which its operator publishes, and for evidence the verifier key of each actor. Without a [witness policy](./guides/witnessing.md), a verified answer shows the entry is in the log the key signs, but not that the log showed everyone the same history.

<Verifier />

Offline proofs are experimental: the format, [c2sp.org/tlog-proof](https://c2sp.org/tlog-proof), is a draft standard. See [Verifying and monitoring](./guides/verifying.md) to check proofs in your own code.

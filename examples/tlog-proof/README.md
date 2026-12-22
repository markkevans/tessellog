# tlog-proof

> **Experimental.** [C2SP tlog-proof](https://c2sp.org/tlog-proof) is still a draft, so the format and this tool may change. See [ADR 13](../../docs/adr/0013-offline-proofs-with-tlog-proof.md).

Makes and verifies offline proofs that an entry is in a log. A proof is one file. It holds the entry's index, its inclusion proof and the log's signed, witness-cosigned checkpoint. Anyone with the log's verifier key can check it without contacting the log.

```sh
pnpm --filter @tessellog/example-tlog-proof tlog-proof make \
  --url https://log.example.com/ --verifier-key "$(cat my-log.pub)" \
  --index 42 [--policy witnesses.policy] [--extra-file context.bin] --out release.tlog-proof

pnpm --filter @tessellog/example-tlog-proof tlog-proof verify release.tlog-proof \
  --verifier-key "$(cat my-log.pub)" --entry release.tar.gz [--policy witnesses.policy]
```

`make` reads a log over HTTP (`--url`) or from a directory (`--dir`). It refuses to make a proof from a checkpoint that doesn't verify, or that doesn't meet `--policy`.

`verify` takes the entry (`--entry FILE`) or its RFC 6962 leaf hash in hex (`--leaf-hash`). It exits with:

| Code | Verdict | Meaning |
|---|---|---|
| 0 | verified | the log signed the checkpoint, the entry is in it, and the witness policy is met |
| 1 | failed | something is proven wrong: the signature, the origin or the inclusion proof |
| 2 | incomplete | nothing is wrong, but the cosignatures don't meet the witness policy |
| 3 | could not run | bad arguments, or an unreadable file, key or policy |

- [`src/verify.ts`](./src/verify.ts): `verifyProof`, which turns `verifyTlogProof`'s verdict into an exit code and a message.
- [`test/tlog-proof.test.ts`](./test/tlog-proof.test.ts) covers each exit code.
- CI's interop suite checks proofs both ways against Go's `transparency-dev/formats` and torchwood.

More: [offline proofs](../../docs/guides/verifying.md#offline-proofs-experimental).

# ML-DSA-44 cosignature vectors

`vectors.json` was generated outside tessellog by `generate.go.txt`, a throwaway Go program. Rename it to `main.go` to run it. It used Go 1.27.4 with:
- `github.com/transparency-dev/formats` at commit `eb86d9b04f9f` (`note.NewSignerForCosignatureV1` and `NewVerifierForCosignatureV1`);
- `filippo.io/mldsa` v1.0.0;
- `golang.org/x/mod` v0.44.0 (`sumdb/note`).

```sh
go mod init mldsagen
go get github.com/transparency-dev/formats@eb86d9b04f9f filippo.io/mldsa@v1.0.0 golang.org/x/mod@v0.44.0
go run . > vectors.json
```

- `cosigners`: two ML-DSA-44 cosigners made from fixed 32-byte seeds (`0x00…0x1f` and `0xa0…0xbf`). Each has its seed, its signer key in Go's `PRIVATE+KEY+…` format (type `0x06` followed by the seed) and its verifier key (type `0x06` followed by the 1,312-byte public key). The key ID is `SHA-256(name || "\n" || 0x06 || public key)[:4]`, as C2SP tlog-checkpoint specifies, and the program checks that `formats` computes the same.
- `cosignedNote`: a checkpoint cosigned by the first cosigner.
- `cosignedNoteWithExtension`: the same checkpoint with an extension line, cosigned by the first cosigner. ML-DSA-44 cosignatures do not cover extension lines.

ML-DSA signing is randomised, so a fresh run gives different signatures with the same keys.

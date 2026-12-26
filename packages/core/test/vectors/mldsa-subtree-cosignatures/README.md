# ML-DSA-44 subtree cosignature vectors

`vectors.json` was generated outside tessellog by `generate.go.txt`, a throwaway Go program. Rename it to `main.go` to run it. It used Go 1.27.4 with:
- `github.com/transparency-dev/formats` at commit `340a9e55b2b7` (`note.NewMLDSASigner`, `SignSubtree` and `VerifySubtree`), the version transparency-dev/witness @ 1b51d1e uses;
- `filippo.io/mldsa` v1.0.0;
- `golang.org/x/crypto` v0.57.0.

It reads the first cosigner from `../mldsa-cosignatures/vectors.json`:

```sh
go mod init mldsasubtreegen
go get github.com/transparency-dev/formats@340a9e55b2b7
go mod tidy
go run . ../mldsa-cosignatures/vectors.json > vectors.json
```

- `cosigner` and `verifierKey`: the cosigner `witness.example/mldsa-a`.
- `subtrees`: subtree cosignatures (c2sp.org/tlog-cosignature, timestamp zero) by that cosigner for the log `example.com/behind-the-sofa`, over `[8, 13)`, `[0, 14)` and `[4, 8)`. Each hash is `SHA-256("subtree <start> <end>")`, standing in for a subtree hash. Each signature is the raw 2,420-byte ML-DSA-44 signature, base64-encoded, as a witness's `sign-subtree` response carries it. The program checks that `formats` verifies each one.

ML-DSA signing is randomised, so a fresh run gives different signatures with the same key.

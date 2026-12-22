# tlog-proof vectors

`vectors.json` was generated outside tessellog by `generate.go.txt`, a throwaway Go program. Rename it to `main.go` to run it. It used:
- `github.com/transparency-dev/formats` at commit `eb86d9b04f9f` (`proof.TLogProof`). The tagged v0.1.1 predates the stricter parsing rules, which match the spec's canonical base64 requirement;
- `filippo.io/torchwood` v0.11.0 (`FormatProof`);
- `golang.org/x/mod` v0.44.0 (`sumdb/note`, `sumdb/tlog`).

Generated on 2026-12-22 with Go 1.27.4:

```sh
go mod init tlogproofgen
go get github.com/transparency-dev/formats@eb86d9b04f9f filippo.io/torchwood@v0.11.0 golang.org/x/mod@v0.44.0
go run . > vectors.json
```

- `marshal`: the `TestMarshal` cases from `formats/proof`, with the bytes `Marshal` wrote.
- `parse`: the inputs of `TestUnmarshalErrors` and `TestRoundTrip`. Each has Go's error (`goError`), or, when Go accepts it, the index, the number of hashes, the extra data (base64) and the checkpoint Go read.
- `signed`: a five-entry log built with `sumdb/tlog`, its checkpoint signed by a freshly generated log key (`example.com/log`) and cosigned by the `x1` and `x2` policy witnesses in `fixtures/witnesses.ts`, and torchwood's proof for entry 3. The program checks that `formats/proof` writes the same bytes.

The test cases are adapted from `transparency-dev/formats` (Apache-2.0, Copyright Google LLC). See NOTICE.

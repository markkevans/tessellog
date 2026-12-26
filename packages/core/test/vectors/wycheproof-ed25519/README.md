# Wycheproof Ed25519 vectors

`ed25519_test.json` is copied unchanged from
[C2SP/wycheproof](https://github.com/C2SP/wycheproof) `testvectors_v1/ed25519_test.json`
at commit `cb2308fa39a7451e03405ef4796d62dc9924d82d` (Apache-2.0). Its SHA-256 is
`ea80ffebac085e21cb9d3e903e7fa2b448d96702da5b31f061d0b83b430b74b3`.

The tests use the public keys of the test groups whose tests carry these flags:

- `MixedOrderPublicKey`: 22 keys, each a prime-order point plus a non-identity torsion point. Wycheproof rates their signatures `acceptable` (tcId 160–180) or `invalid` (tcId 210), noting that verifiers with different subgroup policies may disagree. tessellog refuses these keys when it parses them (ADR 12).
- `SmallOrderPublicKey`: 8 keys of small order, which tessellog already refused.
- `Valid`: honest keys, which must still parse.

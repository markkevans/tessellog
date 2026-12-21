# Ed25519 speccheck vectors

`cases.json` is copied unchanged from
[novifinancial/ed25519-speccheck](https://github.com/novifinancial/ed25519-speccheck)
at commit `65519336fda78a3d016e947df6d82848aca0c9da` (Apache-2.0). Its SHA-256 is
`08e47a36d9aead288664930505584f353fff113ab854f2800db1e4f5b3540450`.

The cases come from Chalkias, Garillot and Nikolaenko, "Taming the many EdDSAs"
(SSR 2020). The upstream README's table gives the order of each public key A:

| Cases | A | Order of A |
|---|---|---|
| 0, 1 | `c7176a70…` | small |
| 2, 8, 9 | `f7badec5…` | mixed |
| 3, 4, 5 | `cdb267ce…` | mixed |
| 6, 7 | `442aad9f…` | full (L) |
| 10, 11 | `ecffffff…` | small, non-canonically encoded |

Cases 0 and 1 are signatures that verify under the small-order key, and OpenSSL
(`node:crypto`) accepts case 0's signature over any message. Cases 8 and 9 encode
R non-canonically, which RFC 8032 refuses.

## Derived input

`NON_CANONICAL_MIXED_ORDER_KEY` in `fixtures/ed25519-speccheck.ts` is not from
speccheck, which has no non-canonical key that isn't small-order. It encodes
y = p + 3 (p = 2^255 − 19) with the sign bit clear. y = 3 is on the curve: Python
(`python3 -I`) found (y² − 1)/(d·y² + 1) to be a square mod p. noble decodes it
leniently (`zip215`) to a point that isn't small-order, and refuses it strictly
because y ≥ p.

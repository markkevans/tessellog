# An Ed25519 signature whose R has a torsion component

`vector.json` holds one signature made on purpose by the key's owner. The public key A is
torsion-free (full order), but the signer added a point T of order 8 to R:

- the secret scalar a comes from the seed SHA-256("tessellog torsioned-R vector"), clamped as RFC 8032 does;
- r = SHA-512("r") mod L, and R' = rB + T, where T is speccheck case 0's small-order key
  (`c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa`);
- k = SHA-512(R' ‖ A ‖ M) mod L and S = r + k·a mod L, with M = "torsion in R".

A cofactored check, 8·S·B = 8·R' + 8·k·A, accepts it, because 8·T = 0. A cofactorless check,
S·B = R' + k·A, refuses it, because T ≠ 0. OpenSSL, through `node:crypto`'s `verify`, refuses
it, and so does Go's `crypto/ed25519`. noble-curves 2.5 accepts it even with `zip215: false`,
because its strict mode is still cofactored. tessellog refuses it, so that it agrees with
cofactorless verifiers on every key it accepts (ADR 12).

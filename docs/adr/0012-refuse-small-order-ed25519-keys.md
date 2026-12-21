# 12. Refuse Ed25519 verifier keys of small order

- Status: accepted
- Date: 2026-12-21

## Context

Under an Ed25519 public key of small order, some signatures verify over any message. Speccheck case 0 (`packages/core/test/vectors/ed25519-speccheck`) is one: OpenSSL, through `node:crypto`, accepts its signature for every message tried. Go's `crypto/ed25519` and `note` accept such keys too.

tessellog already refuses these signatures, because noble's strict mode (`zip215: false`) checks the key's order inside `verify`. Nothing pinned that, though, and a key of small order still parsed. A witness configured with one would show up only as an unmet quorum, and replacing the verifier (with `node:crypto`, say) would bring back forgeries with every test still passing.

C2SP's signed-note and tlog-cosignature say nothing about small-order keys, so ADR 1's rule, which is to match Go where the specs are silent, would accept them.

## Decision

Verifier keys are refused when they are parsed if the Ed25519 public key is of small order or is not canonically encoded. This covers signed-note keys (`0x01`) and cosignature keys (`0x04`), and so it covers log keys, witness keys and `tlog-policy` keys. The error names the key. Speccheck's small-order cases pin the rule, and its full-order key shows that valid keys are still accepted.

Keys of mixed order (with a torsion component) are still accepted. Honest keys are never of mixed order either, but nothing here needs to refuse them.

## Consequences

This is an exception to ADR 1: we refuse keys that Go accepts, even though no spec forbids them. An honest key is never of small order, so no real log, witness or Go-produced key is affected, and we still never produce output that Go rejects.

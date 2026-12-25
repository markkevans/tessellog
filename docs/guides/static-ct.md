# Static CT

[Certificate Transparency](./glossary.md) (CT) is the system of public logs that record the certificates websites use for HTTPS. If a certificate is issued wrongly for someone's site, it can be found there. Browsers only trust certificates that have been logged.

Modern CT logs use a file-based format called [static-ct-api](https://c2sp.org/static-ct-api). `@tessellog/static-ct` handles a log's data in that format:
- certificate and precertificate entries;
- `TileLeaf` data tiles under `tile/data/`;
- `MerkleTreeLeaf` leaf hashing with the `leaf_index` extension;
- RFC 6962 tree-head signatures on checkpoints.

Everything specific to certificates belongs to the CT application you build on top. This application is the log's *personality*, and it handles:
- checking the certificate chains sent to `add-chain` and `add-pre-chain`, and deciding which to accept;
- issuing a **signed certificate timestamp (SCT)** for each accepted certificate, the log's signed promise that the certificate will appear in the log, signed with its own key and, in static CT, carrying the entry's index;
- choosing each entry's `timestamp`, which is the time the log accepted it, in milliseconds;
- serving the `issuer/` endpoint.

## Writing a static-CT log

<!-- snippet: static-ct/append.ts -->
```ts
import { createAppender } from "@tessellog/appender";
import { createRFC6962Signer } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";
import { encodeCtSubmission, staticCtEntriesPath, staticCtLayout, type CtEntry } from "@tessellog/static-ct";

export const openCtLog = async (p256PrivateKey: Uint8Array) => {
  const signer = createRFC6962Signer({ name: "ct.example.com/2026h1", privateKey: p256PrivateKey });
  if (!signer.ok) throw new Error(signer.error);

  const driver = await openPosixDriver({ root: "./ct-log", entriesPath: staticCtEntriesPath });
  const appender = createAppender({ driver, signer: signer.value, layout: staticCtLayout });

  const submit = (entry: CtEntry) => appender.add(encodeCtSubmission(entry));
  return { appender, submit };
};
```

A static CT log differs from a tlog-tiles log in three ways.

**Layout.** `staticCtLayout` hashes each entry as an RFC 6962 `MerkleTreeLeaf` that includes its own index. Bundles become `TileLeaf` data tiles, and entries may be up to 256 KiB. Every submission is validated at `add`.

**Paths.** Bundles live at `tile/data/…`, so you tell the driver with `entriesPath: staticCtEntriesPath`. Every driver accepts it.

**Signatures.** Checkpoints carry an RFC 6962 `TreeHeadSignature`, so existing CT tooling can check them. It's an ECDSA P-256 signature with note signature type `0x05`. `rfc6962VerifierKey({ logUrl, publicKey })` formats the verifier key, and `p256PublicKeyInfo(privateKey)` gives the DER public key it needs.

To keep the private key in AWS KMS instead, create a key with key spec `ECC_NIST_P256` and key usage `SIGN_VERIFY`, and use `createKmsRFC6962Signer` from `@tessellog/signer-aws-kms`. The log name must be lower case, with no scheme or trailing slash, because that is how the verifier key spells it. `verifierKey` on the result is the key to publish.

<!-- snippet: static-ct/kms.ts -->
```ts
import { KMSClient } from "@aws-sdk/client-kms";
import { createKmsRFC6962Signer } from "@tessellog/signer-aws-kms";

export const ctSignerInKms = () =>
  createKmsRFC6962Signer({
    client: new KMSClient({ region: "eu-west-2" }),
    keyId: "alias/ct-2026h1",
    name: "ct.example.com/2026h1",
  });
```

A `CtEntry` is a discriminated union. When `isPrecert` is `true`, the type requires `precertificate` and `issuerKeyHash`. `encodeCtSubmission(entry)` gives you the bytes to pass to `add`. When antispam is on, duplicates are recognised by their certificate.

## Reading one

Give the client and the fetcher the same layout, and parse the RFC 6962 verifier key:

<!-- snippet: static-ct/read.ts -->
```ts
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parseRFC6962VerifierKey } from "@tessellog/core";
import { decodeTileLeaves, staticCtLayout } from "@tessellog/static-ct";

export const certificatesIn = async (baseUrl: string, verifierKey: string) => {
  const logVerifier = parseRFC6962VerifierKey(verifierKey);
  if (!logVerifier.ok) throw new Error(logVerifier.error);

  const client = createLogClient({
    fetcher: createHttpFetcher({ baseUrl, layout: staticCtLayout }),
    origin: logVerifier.value.name,
    logVerifier: logVerifier.value,
    layout: staticCtLayout,
  });
  const latest = await client.latestCheckpoint();
  if (!latest.ok) throw new Error(latest.error);

  for await (const streamed of client.entries({ checkpoint: latest.value.checkpoint })) {
    if (!streamed.ok) throw new Error(streamed.error);
    const decoded = decodeTileLeaves(streamed.value.entry);
    if (decoded.ok) console.log(streamed.value.index, decoded.value[0]?.entry.isPrecert);
  }
};
```

Streamed entries come back as CT submissions. `decodeTileLeaves` turns them back into `CtEntry` values.

### What a proof covers

The static-ct-api leaf hash covers only part of an entry:
- the timestamp;
- whether it is a certificate or a precertificate;
- the certificate, which for a precertificate is its TBSCertificate;
- the issuer key hash, for a precertificate;
- the leaf index.

It doesn't cover the full `precertificate` or the `fingerprintsChain`. A server could swap either for something else, and the entry would still be proven. To trust them, check them yourself: `certificate` should be the precertificate's TBSCertificate, changed as RFC 6962 section 3.2 describes, and each fingerprint is the SHA-256 of an issuer certificate, which you can fetch from `issuer/` and hash.

## Compatibility

The tests verify a real checkpoint from the Rome static-CT log with RFC 6962 verification. RSA keys aren't supported, because static CT uses P-256. See [ADR 10](../adr/0010-static-ct.md).

# Static CT

[Certificate Transparency](./glossary.md) (CT) is the system of public logs that record the certificates websites use for HTTPS, so a certificate issued wrongly for someone's site can be found. Browsers only trust certificates that have been logged. [static-ct-api](https://c2sp.org/static-ct-api) is the file-based format modern CT logs use. `@tessellog/static-ct` handles the log's data in that format:
- certificate and precertificate entries;
- `TileLeaf` data tiles under `tile/data/`;
- `MerkleTreeLeaf` leaf hashing with the `leaf_index` extension;
- RFC 6962 tree-head signatures on checkpoints.

Everything specific to certificates belongs to a CT application built on top (its *personality*):
- checking the certificate chains it is sent (`add-chain` and `add-pre-chain`) and deciding which to accept;
- issuing the **signed certificate timestamp (SCT)** that a CT log returns for each accepted certificate, a signed promise that the certificate will appear in the log. SCTs are signed with the log's own key, and in static CT they carry the entry's index;
- choosing each entry's `timestamp`, the time the log accepted it, in milliseconds;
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

Three things differ from a tlog-tiles log:
- **Layout.** `staticCtLayout` hashes each entry as an RFC 6962 `MerkleTreeLeaf` that includes its own index. Bundles become `TileLeaf` data tiles, and entries may be up to 256 KiB. Every submission is validated at `add`.
- **Paths.** Bundles live at `tile/data/…`. The driver must be told with `entriesPath: staticCtEntriesPath`, which every driver accepts.
- **Signatures.** Checkpoints carry an RFC 6962 `TreeHeadSignature` (ECDSA P-256, note signature type `0x05`), so existing CT tooling can check them. `rfc6962VerifierKey({ logUrl, publicKey })` formats the verifier key. `p256PublicKeyInfo(privateKey)` gives the DER public key it needs.

A `CtEntry` is a discriminated union. For a precertificate (`isPrecert: true`), the type requires `precertificate` and `issuerKeyHash`. `encodeCtSubmission(entry)` gives the bytes to pass to `add`. Duplicates are recognised by certificate when antispam is on.

## Reading one

Give the client and fetcher the same layout, and parse the RFC 6962 verifier key:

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

Streamed entries come back as CT submissions, which `decodeTileLeaves` turns back into `CtEntry` values.

## Compatibility

RFC 6962 verification is tested against a real checkpoint from the Rome static-CT log. RSA keys are not supported, since static CT uses P-256. See [ADR 10](../adr/0010-static-ct.md).

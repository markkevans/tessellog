# @tessellog/static-ct

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/static-ct/)

tessellog is a TypeScript library for **transparency logs**: public lists of records that can only grow, and that anyone can check for themselves. New to them? Read the [Overview](https://markkevans.github.io/tessellog/guides/concepts) and the [glossary](https://markkevans.github.io/tessellog/guides/glossary).

Support for **Certificate Transparency (CT)** logs in tessellog. CT logs publicly record the certificates that websites use for HTTPS, so a certificate issued wrongly for someone's site can be found. This package implements the [static-ct-api](https://c2sp.org/static-ct-api) format, the file-based form of a CT log:
- CT entries (certificates and precertificates, the draft form of a certificate submitted before it is issued);
- the data tiles readers download (`TileLeaf`);
- the way CT hashes each entry (`MerkleTreeLeaf`);
- an `EntryLayout`, which tells the appender, client and migration to use this format.

It covers the log's data only. Checking submitted certificate chains and issuing signed promises to include them (SCTs) belong to the application built on top. See [Static CT](https://markkevans.github.io/tessellog/guides/static-ct).

```sh
npm install @tessellog/static-ct @tessellog/appender @tessellog/core
```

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

## API

- `staticCtLayout`: pass it as the appender's, client's and fetcher's `layout`.
- `staticCtEntriesPath`: pass it as the driver's `entriesPath` (`tile/data/…`).
- `encodeCtSubmission(entry)`: the bytes to `add`.
- `CtEntry`, a discriminated union that requires precertificate fields when `isPrecert` is true.
- `encodeTileLeaf`, `decodeTileLeaves`, `merkleTreeLeafHash` and `ctIdentity`.

X.509 parsing, `add-chain` and the `issuer/` endpoint belong to the CT personality on top.

Guide: [static CT](https://github.com/markkevans/tessellog/blob/main/docs/guides/static-ct.md).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.

---
"@tessellog/appender": minor
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
"@tessellog/driver-conformance": minor
---

**Breaking for custom object stores:** `ObjectStore` gains `create(key, data)`, which writes only if nothing is stored under the key and returns whether it did (`If-None-Match: *` on S3, `onlyIf: { etagDoesNotMatch: "*" }` on R2). The object-store driver now writes tiles and entry bundles with it. An object that is already there with the same content, as after a crash, is accepted. Different content is refused with "refusing to replace …, which already holds different content", as the POSIX driver does. If the store refuses the write itself, as an R2 bucket lock does, the driver accepts the object when it already holds the same content. `describeObjectStore` checks `create`.

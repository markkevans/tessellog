---
"@tessellog/audit-trail": minor
---

The file and object evidence stores record their format (ADR 19): `tessellog evidence format 1` in `.format` at the store's root or prefix, a name no session can take. `createFileEvidenceStore` and `createObjectEvidenceStore` now return a promise. A stored event's fields are now always written in the same order, with `index` last as the recorder writes them, so an event saved again from a read is stored in the same bytes.

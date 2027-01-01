---
"@tessellog/appender": minor
---

What a storage driver or antispam store implements has moved to `@tessellog/appender/driver` (ADR 18): `LogDriver`, `TreeState`, `SequencedBatch`, `IntegrationUpdate`, `EntryBundle`, `AntispamStore`, `FollowedEntry`, and the errors a driver throws, `TreeStateChangedError` and `CheckpointChangedError`.

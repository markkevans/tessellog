# Benchmark

`pnpm bench` (from the repository root) measures how fast tessellog adds and checks entries, and how much space a log takes. The results, and what they mean, are in [Performance](../docs/guides/performance.md).

Run one part with `pnpm --filter @tessellog/bench bench <part>`, where the part is `append`, `latency`, `http`, `proofs` or `storage`. The figures vary with your machine and how busy it is, so compare runs made on the same machine.

The earlier client streaming benchmark is still available as `pnpm bench:streaming` ([`packages/client/bench`](../packages/client/bench)).

# Examples

Each example is a workspace package with tests, which CI runs.

| Example | Shows |
|---|---|
| [`keygen`](./keygen) | generating log and witness keys |
| [`posix-oneshot`](./posix-oneshot) | adding files to a log on disk |
| [`http-log`](./http-log) | an HTTP log service on local disk |
| [`aws-log`](./aws-log) | an HTTP log service on S3 and DynamoDB, whose clients read from S3 |
| [`cloudflare-worker`](./cloudflare-worker) | a Worker and Durable Object over R2 and D1 |
| [`witness-server`](./witness-server) | a standalone witness with persistent state |
| [`monitor`](./monitor) | watching a log for forks, rollbacks and unprovable entries |
| [`release-transparency`](./release-transparency) | release transparency for a software project: signed, logged manifests, verify-before-install and alerts on releases you didn't make |
| [`agent-audit`](./agent-audit) | a tamper-evident audit trail for an AI agent built with AWS Strands on Claude: private records, signed salted commitments, offline evidence and an auditor |
| [`tlog-proof`](./tlog-proof) | making and verifying offline proofs that an entry is in a log (experimental) |

Run them from the repository root after `pnpm install`, for example `pnpm --filter @tessellog/example-http-log start`. File paths you pass are relative to the folder you run the command from. A tool run without arguments prints its usage. Every tool exits with 3 when it can't run (bad arguments, a missing file or an invalid key). The checking tools exit with 1 when something is proven wrong.

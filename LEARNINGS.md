# Learnings: phase 9

## Gotchas

### The write path lacked the client's bundle-width check
- **Context**: step 1, a stored partial bundle that had lost its last entries.
- **Issue**: the integrator compared only the entries present with the tile, so a short bundle passed and was rewritten without its tail; the mirror push decoded bundles by hand with the same gap.
- **Solution**: `decodeStoredBundle` refuses any bundle whose entry count isn't its width, and every appender reader (integration, antispam follower, migration, mirroring) goes through it. Migration decodes a fallback full bundle at its full width before slicing.

### Taking over a stale lock by deleting it races
- **Context**: step 3, the POSIX lock.
- **Issue**: two openers that both judged a lock stale could both delete and recreate it; the second delete removed the first opener's fresh lock.
- **Solution**: claim `lock.takeover-<pid>` with `wx`, re-read the lock and delete it only if it still names the crashed holder, then drop the claim. Test the re-read by mocking `open` to rewrite the lock right after the claim. The client's trust store lock (step 8) has the same race.

### Probing sequence numbers until one is missing is not a listing
- **Context**: step 4, the object evidence store.
- **Issue**: `read` and `forget` got keys 0, 1, 2… until one was missing, so a gap or a half-finished `forget` hid every later event, and `forget` left records and salts behind. The file store listed its directory and was fine.
- **Solution**: `ObjectStore.list(prefix)` (S3 continuation tokens, R2 cursors, both tested past 1,000 keys). The log driver still never lists, so ADR 8's "no list permission" holds for logs; the evidence bucket needs `s3:ListBucket`.

### A concurrency test that passes before the fix proves nothing
- **Context**: step 8, the trust store's lock takeover.
- **Issue**: eight concurrent in-process saves over a stale lock never hit the race; the test passed six times out of six on the old code.
- **Solution**: delete it, and test the guard by mocking `open` so a rival rewrites the lock right after the claim. The POSIX lock's concurrency test (step 3) did fail first, so it stays.

### A snippet that is only type-checked can still be broken
- **Context**: step 11, the key-directory watcher and the web-app-audit service.
- **Issue**: both snippets compiled and stayed in sync with their guides, but nothing ran them. One crashed on any entry that wasn't JSON; the other cached a failed session for the rest of the day.
- **Solution**: run long-running or networked snippets as a reader would, as a child process through `tsx` (`docs/test/key-directory.test.ts`, and `web-app-audit.test.ts` against Floci). Inject the fault through the environment, such as a bucket that doesn't exist yet, rather than by editing the snippet.

### `go run` hides the real process behind a parent
- **Context**: step 11, interop's Go witness.
- **Issue**: `$!` is the subshell running `go run`; the server is a grandchild. Killing `$!` leaves the server, so the script used a machine-wide `pkill`, which killed other runs' witnesses.
- **Solution**: `kill_tree` walks `pgrep -P` from `$!`. Checked by hand with a decoy `sign-subtree --mode serve` process, which survives a full interop run.

## Patterns that worked

## Decisions made

## Edge cases

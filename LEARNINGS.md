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

## Patterns that worked

## Decisions made

## Edge cases

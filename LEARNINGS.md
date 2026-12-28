# Learnings: phase 9

## Gotchas

### The write path lacked the client's bundle-width check
- **Context**: step 1, a stored partial bundle that had lost its last entries.
- **Issue**: the integrator compared only the entries present with the tile, so a short bundle passed and was rewritten without its tail; the mirror push decoded bundles by hand with the same gap.
- **Solution**: `decodeStoredBundle` refuses any bundle whose entry count isn't its width, and every appender reader (integration, antispam follower, migration, mirroring) goes through it. Migration decodes a fallback full bundle at its full width before slicing.

## Patterns that worked

## Decisions made

## Edge cases

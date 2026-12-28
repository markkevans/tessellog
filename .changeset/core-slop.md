---
"@tessellog/core": minor
---

`partialBundlesPrefix`, `partialPathsOf` and `partialPrefixesOf` now require the entries path, so a driver with its own layout can't fall back to tlog-tiles paths by leaving it out. Pass `entriesPath` for the standard layout. `TileReader` is exported from its own module rather than through `integrate`'s, with no change to what `@tessellog/core` exports.

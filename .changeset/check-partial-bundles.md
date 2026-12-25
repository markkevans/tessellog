---
"@tessellog/appender": patch
---

Before extending the right-edge partial entry bundle, the integrator checks each stored entry's leaf hash against the level-0 tile it has just verified against the root. Before, an entry altered at rest was copied into the next bundle and eventually into a full bundle that can only be written once, with nothing reported. A mismatch is now refused as "the stored entry bundle … doesn't match its tile".

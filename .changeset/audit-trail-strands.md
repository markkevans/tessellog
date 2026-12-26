---
"@tessellog/audit-trail": minor
---

`recordAgent({ agent, session })`, from the new `@tessellog/audit-trail/strands` entry, records an AWS Strands agent into an audit trail as it works: each prompt, model reply, tool call and tool result, in order. `@strands-agents/sdk` (1.29 or later) is an optional peer dependency, so the main entry doesn't need it.

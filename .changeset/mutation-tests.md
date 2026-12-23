---
"@tessellog/audit-trail": patch
"@tessellog/cli": patch
---

More tests, found by mutation testing, and a documented limit: an audit can't tell that events were left off the end of a session, so close each session with a final event.

---
"@tessellog/driver-aws": patch
---

DynamoDB index reservation adds jitter to its backoff. Writers that lost a race together used to wait exactly as long as each other and collide again in lockstep until they ran out of attempts.

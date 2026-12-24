---
"@tessellog/core": patch
---

`parsePolicy` no longer throws, or returns something that isn't a result, for a line whose keyword names an object property such as `valueOf` or `__proto__`. It reports `unknown keyword` like any other word. Found by the new property-based tests of every untrusted parser.

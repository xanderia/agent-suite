---
type: Fixture-Concept
title: Links
description: Resolving, broken and ignored links.
---

# Links

- [Resolves](Stale.md#stale) and [a directory with parentheses](Definition%20(Server)/)
- [Broken](Missing.md)
- In angle brackets: [resolves](<Bad Status.md#bad-status>), [with a title](<Bad Status.md> "Bad (status)"), [with parentheses](<Definition (Server)/Server.md>), [the web](<https://example.com/a b>), [broken](<Missing Too.md>)
- With a title: [resolves](Stale.md "Stale"), [broken](Missing.md "Missing")
- A malformed escape is broken, not a crash: [100%](100%.md)
- `[In a code span](Ignored.md)` is ignored, so is [the web](https://example.com) and [an anchor](#links)

```
[In a fence](Also%20Ignored.md)
```

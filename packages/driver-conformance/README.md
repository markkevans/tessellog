# @tessellog/driver-conformance

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/driver-conformance/)

tessellog is a TypeScript library for **transparency logs**: public lists of records that can only grow, and that anyone can check for themselves. New to them? Read the [Overview](https://markkevans.github.io/tessellog/guides/concepts) and the [glossary](https://markkevans.github.io/tessellog/guides/glossary).

Ready-made automated tests, for the [Vitest](https://vitest.dev) test runner, that check a tessellog storage driver or store behaves correctly: positions are never handed out twice, nothing is lost on restart, and only one writer can work at a time. Every driver in tessellog passes them. Run them against your own. [Choosing a storage driver](https://markkevans.github.io/tessellog/guides/drivers#writing-your-own-driver) explains writing a driver.

```sh
npm install --save-dev @tessellog/driver-conformance vitest
```

<!-- snippet: drivers/conformance.ts -->
```ts
import { createMemoryDriver } from "@tessellog/appender";
import { describeLogDriver } from "@tessellog/driver-conformance";

describeLogDriver("my driver", async () => {
  const driver = createMemoryDriver();
  return { driver, cleanup: async () => undefined };
});
```

## Suites

| Suite | For |
|---|---|
| `describeLogDriver(name, setup)` | a whole `LogDriver` |
| `describeObjectStore(name, setup)` | an `ObjectStore` for `@tessellog/driver-object-store` |
| `describeCoordinator(name, setup)` | a `Coordinator` |
| `describeAntispamStore(name, setup)` | an `AntispamStore` |
| `describeWitnessStore(name, setup)` | a `WitnessStore` |
| `describeLogDriverRestarts(name, setup)` | a driver that persists: reopening continues, and a second writer is refused while one is open |
| `describeExpiringLease(name, setup)` | a driver with an expiring lease: a new writer takes over, and the stale one then fails |
| `describeSharedCoordinator(name, setup)` | a `Coordinator` whose second instance over the same storage continues where the first stopped |
| `describePayloadCoordinator(name, setup)` | a `Coordinator` that keeps batches in an `ObjectStore`: missing or corrupt batches are refused |
| `describeSharedAntispamStore(name, setup)` | an `AntispamStore` whose second instance sees what the first recorded |

Each `setup` returns a fresh, empty subject and a `cleanup` function. The last five also take the backend's own error messages, and a way to open a second instance over the same storage. `vitest` is a peer dependency.

Guide: [choosing a storage driver](https://github.com/markkevans/tessellog/blob/main/docs/guides/drivers.md#testing-a-driver).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.

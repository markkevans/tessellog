# @tessellog/driver-conformance

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/driver-conformance/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Ready-made automated tests, for the [Vitest](https://vitest.dev) test runner, that check a tessellog storage driver or store behaves correctly: positions are never handed out twice, nothing is lost on restart, and only one writer can work at a time. The built-in drivers pass them, and you can run them against your own. [Choosing a storage driver](https://markkevans.github.io/tessellog/guides/drivers#writing-your-own-driver) explains writing a driver.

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
| `describeMirrorStore(name, setup)`, from `@tessellog/driver-conformance/experimental` | a `MirrorStore` (tlog-mirror) |
| `describeLogDriverRestarts(name, setup)` | a driver that persists: reopening continues, and a second writer is refused while one is open |
| `describeExpiringLease(name, setup)` | a driver with an expiring lease: a new writer takes over, and the stale one then fails |
| `describeSharedCoordinator(name, setup)` | a `Coordinator` whose second instance over the same storage continues where the first stopped |
| `describePayloadCoordinator(name, setup)` | a `Coordinator` that keeps batches in an `ObjectStore`: missing or corrupt batches are refused |
| `describeSharedAntispamStore(name, setup)` | an `AntispamStore` whose second instance sees what the first recorded |

Each `setup` returns a fresh, empty subject and a `cleanup` function. The last five also take the backend's own error messages, and a way to open a second instance over the same storage. `vitest` is a peer dependency.

## Fault injection and invariants

`faultyDriver(driver, faults)` wraps a `LogDriver` and makes a chosen call fail. A fault names the method, which call of it (counting from 1) and its kind. A `"fail"` fault fails that one call. A `"crash"` fault fails that call and every later one, as if the process had died, so you can reopen the storage and check what survived.

`checkLogInvariants({ driver, origin, logVerifier, acknowledged, checkpoints })` checks the three things a log must never get wrong, and returns a list of problems (empty when all is well):
- every entry you were told was added verifies at the index you were given, in the latest checkpoint;
- every published checkpoint is consistent with the one before it;
- the published size never goes down.

Use them together: inject a fault, let the appender carry on or restart it, then check the invariants.

Guide: [choosing a storage driver](https://github.com/markkevans/tessellog/blob/main/docs/guides/drivers.md#testing-a-driver).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.

import { access } from "node:fs/promises";
import { join } from "node:path";
import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import type { LogDriver } from "@tessellog/appender/driver";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { openCheckpoint, signerFromKey, verifierFromKey } from "@tessellog/core";
import { faultyDriver, type Fault } from "@tessellog/driver-conformance";
import { openPosixDriver } from "@tessellog/driver-posix";
import { afterEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../snippets/operations/migrate.js";
import { runUntilSignalled, freeze } from "../snippets/operations/shutdown.js";
import { healthProblems } from "../snippets/operations/status.js";
import { inFolder } from "./fixtures/folder.js";
import { logKeys, withLog } from "./fixtures/served-log.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const signer = () => signerFromKey(logKeys().signerKey);

const failingIntegration = (): LogDriver => ({
  ...createMemoryDriver(),
  writeIntegration: async () => {
    throw new Error("disk full");
  },
});

const checkpointWritesFailingAfterTheFirst = (): LogDriver =>
  faultyDriver(
    createMemoryDriver(),
    Array.from({ length: 10_000 }, (_, i): Fault => ({ method: "writeCheckpoint", call: i + 2, kind: "fail" })),
  );

const withAppender = async (driver: LogDriver, test: (appender: Appender) => Promise<void>): Promise<void> => {
  const appender = createAppender({ driver, signer: signer(), batching: { writeAtSize: 1 }, checkpointInterval: 10, onError: () => undefined });
  try {
    await test(appender);
  } finally {
    await appender.shutdown().catch(() => undefined);
  }
};

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

describe("the operations guide's health check", () => {
  it("finds no problems with a log that publishes what it is given", () =>
    withAppender(createMemoryDriver(), async (appender) => {
      await appender.awaitPublication((await appender.add(new TextEncoder().encode("entry"))).index);
      expect(healthProblems(appender, 10)).toEqual([]);
    }));

  it("reports entries left in the tree but unpublished for five checkpoint intervals, and the failure behind them", () =>
    withAppender(checkpointWritesFailingAfterTheFirst(), async (appender) => {
      await appender.add(new TextEncoder().encode("entry"));
      await vi.waitFor(() =>
        expect(healthProblems(appender, 10)).toEqual([
          "1 entries are waiting to be published",
          expect.stringMatching(/^background work is failing: injected failure: writeCheckpoint call \d+$/),
        ]),
      );
    }));

  it("reports a failing integration, whose entries never reach the tree", () =>
    withAppender(failingIntegration(), async (appender) => {
      await appender.add(new TextEncoder().encode("entry"));
      await vi.waitFor(() => expect(appender.status().lastFailure).toBeDefined());
      expect(healthProblems(appender, 10)).toEqual(["background work is failing: disk full"]);
    }));
});

describe("the operations guide's shutdown and freeze", () => {
  it("publishes what it accepted when signalled, and the frozen log reads back at that size", () =>
    inFolder(async (folder) => {
      const appender = await runUntilSignalled(signer());
      await Promise.all(["one", "two", "three"].map((text) => appender.add(new TextEncoder().encode(text))));
      process.emit("SIGTERM");
      await vi.waitFor(async () => expect(await exists(join(folder, "my-log", ".state", "lock"))).toBe(false));
      const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const reader = await freeze();
      expect(printed.mock.calls).toEqual([["frozen at 3 entries"]]);
      expect(await reader.integratedSize()).toBe(3n);
    }));
});

describe("the operations guide's migration", () => {
  it("copies a log over HTTP, and an appender started on the copy publishes the source's tree", () =>
    withLog(({ url, signerKey, logVerifier, add }) =>
      inFolder(async () => {
        const sourceSize = BigInt((await Promise.all(["a", "b", "c", "d"].map(add))).length);
        const source = await createLogClient({ fetcher: createHttpFetcher({ baseUrl: url }), logVerifier }).latestCheckpoint();
        if (!source.ok) throw new Error(source.error);
        const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
        await migrate(url, logVerifier);
        expect(printed.mock.calls).toEqual([["copied and verified; start an appender on ./migrated-log"]]);

        const driver = await openPosixDriver({ root: "./migrated-log" });
        const appender = createAppender({ driver, signer: signerFromKey(signerKey), firstPublication: true, checkpointInterval: 10 });
        try {
          const published = await appender.awaitPublication(sourceSize - 1n);
          const checkpoint = await openCheckpoint({ message: published, origin: logVerifier.name, logVerifier });
          if (!checkpoint.ok) throw new Error(checkpoint.error);
          expect(checkpoint.value.checkpoint).toEqual(source.value.checkpoint);
        } finally {
          await appender.shutdown();
          await driver.close();
        }
      }),
    ));

  it("reports a source it can't verify", () =>
    withLog(({ url }) =>
      inFolder(async () => {
        await expect(migrate(url, verifierFromKey(logKeys().verifierKey))).rejects.toEqual(new Error("note has no verifiable signatures"));
      }),
    ));
});

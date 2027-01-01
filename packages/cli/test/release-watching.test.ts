import { createMemoryCheckpointStore, type CheckpointStore } from "@tessellog/client";
import { signNote, type NoteSigner } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createReleaseWatcher, formatManifest, publishRelease, type ReleaseWatcher } from "../src/experimental.js";
import { LOG_URL, logKeys, maintainer, releaseOf, thief, withReleaseLog, type ReleaseLog } from "./release-log.js";

const publish = async (log: ReleaseLog, version: string, publisher: NoteSigner = maintainer.signer): Promise<string> => {
  const release = await publishRelease({ manifest: releaseOf(version), publisher, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: log.proofs, fetch: log.fetch });
  if (release.kind !== "published") throw new Error(release.error);
  return release.release.manifest;
};

const addRaw = async (log: ReleaseLog, text: string): Promise<bigint> =>
  BigInt((await (await log.fetch(new URL("add", LOG_URL), { method: "POST", body: new TextEncoder().encode(text) })).text()).trim());

const watcherFor = (log: ReleaseLog, published: ReadonlySet<string>, trustStore?: CheckpointStore): ReleaseWatcher =>
  createReleaseWatcher({
    client: log.client,
    publisher: maintainer.verifier,
    wasPublished: (manifest) => published.has(manifest),
    ...(trustStore === undefined ? {} : { trustStore }),
  });

const alertsOf = async (watcher: ReleaseWatcher) => {
  const polled = await watcher.poll();
  if (!polled.ok) throw new Error(polled.error);
  return polled.value.alerts;
};

describe("watching the log for releases you did not make", () => {
  it("stays quiet about the releases you published", () =>
    withReleaseLog(async (log) => {
      const published = new Set([await publish(log, "1.2.0"), await publish(log, "1.3.0")]);
      const polled = await watcherFor(log, published).poll();
      expect(polled.ok && polled.value).toEqual({ checkpoint: expect.objectContaining({ size: 2n }), newEntries: 2n, stale: false, alerts: [] });
    }));

  it("raises an alert for a release signed with your key that you did not publish", () =>
    withReleaseLog(async (log) => {
      const published = new Set([await publish(log, "1.2.0")]);
      await publish(log, "1.2.1");
      expect(await alertsOf(watcherFor(log, published))).toEqual([
        {
          index: 1n,
          version: "1.2.1",
          message: "example.com/widget 1.2.1 (log index 1) is signed with your release key, but you did not publish it",
        },
      ]);
    }));

  it("ignores entries that your key did not sign, or that are not releases", () =>
    withReleaseLog(async (log) => {
      await publish(log, "6.6.6", thief.signer);
      await addRaw(log, "an unrelated entry");
      const lunch = await signNote({ text: "lunch at noon\n", signers: [maintainer.signer] });
      await addRaw(log, lunch.ok ? lunch.value : "");
      expect(await alertsOf(watcherFor(log, new Set()))).toEqual([]);
    }));

  it("raises an alert for a release signed with your key under another project's name", () =>
    withReleaseLog(async (log) => {
      const otherProject = await signNote({
        text: formatManifest({ ...releaseOf("1.0.1"), project: "example.com/widget-hotfix" }),
        signers: [maintainer.signer],
      });
      const index = await addRaw(log, otherProject.ok ? otherProject.value : "");
      expect(await alertsOf(watcherFor(log, new Set()))).toEqual([
        {
          index,
          version: "1.0.1",
          message: `example.com/widget-hotfix 1.0.1 (log index ${index}) is signed with your release key, but you did not publish it`,
        },
      ]);
    }));

  it("reports only new entries on later polls", () =>
    withReleaseLog(async (log) => {
      const watcher = watcherFor(log, new Set());
      await publish(log, "2.0.0");
      expect(await alertsOf(watcher)).toHaveLength(1);
      await publish(log, "2.0.1");
      expect((await alertsOf(watcher)).map(({ version }) => version)).toEqual(["2.0.1"]);
    }));

  it("resumes from a checkpoint it trusted before", () =>
    withReleaseLog(async (log) => {
      const trustStore = createMemoryCheckpointStore();
      await publish(log, "3.0.0");
      await alertsOf(watcherFor(log, new Set(), trustStore));
      const resumed = watcherFor(log, new Set(), trustStore);
      await publish(log, "3.0.1");
      expect((await alertsOf(resumed)).map(({ version }) => version)).toEqual(["3.0.1"]);
    }));

  it("reports a log it cannot read", () =>
    withReleaseLog(async (log) => {
      expect(await watcherFor(log, new Set()).poll()).toEqual({ ok: false, error: "log has no published checkpoint" });
    }));
});

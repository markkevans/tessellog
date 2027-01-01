import type { TileAddress } from "@tessellog/core";
import { messageOf } from "@tessellog/core/internal";
import { createBatcher, type AddResult } from "./batching.js";
import type { BundleAddress, LogDriver } from "./log-driver.js";
import {
  inMemoryDeduplication,
  layered,
  persistentDeduplication,
  withoutDeduplication,
  type Deduplicate,
} from "./dedup.js";
import { createFollower, noFollower } from "./follower.js";
import { startGarbageCollection } from "./garbage-collection.js";
import { EntryTooLargeError } from "./errors.js";
import { createIntegrator } from "./integrator.js";
import { requireNotBehind } from "./published.js";
import type { EntryLayout } from "./layout.js";
import {
  resolveAppenderOptions,
  type AppenderOptions,
  type ResolvedAppenderOptions,
} from "./options.js";
import { startPublishing, type AwaitOptions } from "./publishing.js";
import { createPushback } from "./pushback.js";
import { witnessedPublication } from "./witnessing.js";
import { startMirroring } from "./mirroring.js";

export type LogReader = {
  readonly integratedSize: () => Promise<bigint>;
  readonly readTile: (address: TileAddress) => Promise<Uint8Array | undefined>;
  readonly readEntryBundle: (address: BundleAddress) => Promise<Uint8Array | undefined>;
  readonly readCheckpoint: () => Promise<Uint8Array | undefined>;
};

export type BackgroundFailure = { readonly message: string; readonly at: number };

export type AppenderStatus = {
  readonly integratedSize: bigint | undefined;
  readonly publishedSize: bigint | undefined;
  readonly unpublishedEntries: bigint;
  readonly lastPublishedAt: number | undefined;
  readonly lastFailure: BackgroundFailure | undefined;
  readonly healthy: boolean;
};

export type Appender = {
  readonly add: (entry: Uint8Array) => Promise<AddResult>;
  readonly status: () => AppenderStatus;
  readonly awaitPublication: (index: bigint, options?: AwaitOptions) => Promise<Uint8Array>;
  readonly shutdown: () => Promise<void>;
  readonly reader: LogReader;
};

const deduplicationFor = (
  antispam: ResolvedAppenderOptions["antispam"],
  driver: LogDriver,
  layout: EntryLayout,
): Deduplicate => {
  if (antispam === undefined) {
    return withoutDeduplication;
  }
  const inMemory = inMemoryDeduplication(antispam.inMemoryEntries, layout.identity);
  return antispam.store === undefined
    ? inMemory
    : layered(
        inMemory,
        persistentDeduplication({
          store: antispam.store,
          identify: layout.identity,
          integratedSize: async () => (await driver.readTreeState()).size,
          pushbackThreshold: antispam.pushbackThreshold,
        }),
      );
};

export const createLogReader = ({ driver }: { readonly driver: LogDriver }): LogReader => ({
  integratedSize: async () => (await driver.readTreeState()).size,
  readTile: (address) => driver.readTile(address),
  readEntryBundle: (address) => driver.readEntryBundle(address),
  readCheckpoint: () => driver.readCheckpoint(),
});

export const createAppender = (options: AppenderOptions): Appender => {
  const {
    driver,
    signer,
    logVerifier,
    additionalSigners,
    origin = signer.name,
    checkpointInterval,
    checkpointRepublishInterval,
    batching,
    pushback,
    antispam,
    witnessing,
    mirroring: mirroringSettings,
    garbageCollection,
    layout,
    firstPublication,
    onError: reportError,
    errorRepeatInterval,
  } = resolveAppenderOptions(options);
  let lastFailure: BackgroundFailure | undefined;
  let lastReportedAt = 0;
  let integratedSize: bigint | undefined;
  const publishedSince = (at: number): boolean => (publishing.lastPublishedAt() ?? Number.NEGATIVE_INFINITY) >= at;
  const onError = (error: unknown): void => {
    const message = messageOf(error);
    const now = Date.now();
    const ongoing = lastFailure !== undefined && lastFailure.message === message && !publishedSince(lastFailure.at);
    lastFailure = { message, at: now };
    if (ongoing && now - lastReportedAt < errorRepeatInterval) {
      return;
    }
    lastReportedAt = now;
    reportError(error);
  };
  const deduplicate = deduplicationFor(antispam, driver, layout);
  const outstanding = createPushback(pushback);
  const follower =
    antispam?.store === undefined
      ? noFollower
      : createFollower({ driver, layout, store: antispam.store, onError });
  const mirroring =
    mirroringSettings === undefined ? undefined : startMirroring({ settings: mirroringSettings, driver, layout, onError });
  const publishing = startPublishing({
    driver,
    signers: [signer, ...additionalSigners],
    logVerifier,
    firstPublication,
    origin,
    interval: checkpointInterval,
    republishInterval: checkpointRepublishInterval,
    witnessed:
      witnessing === undefined
        ? async (checkpoint) => checkpoint
        : witnessedPublication(witnessing, driver),
    onPublished: (checkpoint, size) => mirroring?.published(new TextDecoder().decode(checkpoint), size),
    onError,
  });
  const integrator = createIntegrator({
    driver,
    layout,
    onError,
    onIntegrated: (size) => {
      integratedSize = size;
      outstanding.integratedTo(size);
      follower.schedule();
    },
    checkBeforeStarting: async () => {
      await requireNotBehind(driver, origin, logVerifier);
      if ((await driver.readCheckpoint()) === undefined && (await driver.readTreeState()).size === 0n) {
        await publishing.publishNow();
      }
    },
  });
  integrator.schedule();
  const collector = startGarbageCollection({
    driver,
    interval: garbageCollection.interval,
    publishedSize: publishing.publishedSize,
    onError,
  });
  const batch = createBatcher({
    ...batching,
    sequence: async (entries) => {
      const firstIndex = await driver.sequence(entries);
      integrator.schedule();
      return firstIndex;
    },
  });
  let shutDown = false;
  const refuseAfterShutdown = (): void => {
    if (shutDown) {
      throw new Error("appender has been shut down");
    }
  };
  return {
    add: async (entry) => {
      refuseAfterShutdown();
      if (entry.length > layout.maxEntryBytes) {
        throw new EntryTooLargeError(entry.length, layout.maxEntryBytes);
      }
      const invalid = layout.validateEntry(entry);
      if (invalid !== undefined) {
        throw new Error(invalid);
      }
      return deduplicate(entry, (unique) => {
        refuseAfterShutdown();
        return outstanding.guard(() => batch.add(unique));
      });
    },
    status: () => {
      const publishedSize = publishing.publishedSize();
      return {
        integratedSize,
        publishedSize,
        unpublishedEntries: (integratedSize ?? publishedSize ?? 0n) - (publishedSize ?? 0n),
        lastPublishedAt: publishing.lastPublishedAt(),
        lastFailure,
        healthy: lastFailure === undefined || publishedSince(lastFailure.at),
      };
    },
    awaitPublication: publishing.awaitPublication,
    shutdown: async () => {
      shutDown = true;
      await batch.drain();
      await integrator.idle();
      follower.schedule();
      await follower.idle();
      await publishing.stop();
      await mirroring?.stop();
      await collector.stop();
    },
    reader: createLogReader({ driver }),
  };
};
